import { BUILTIN_LYRICS_SERVER_ID } from './builtinConnectors';
import { parseJsonLenient } from './llmJsonExtract';
import type { McpServerView } from './types';

export type McpStepAccess = 'read' | 'write' | 'delete';

const ACCESS_RANK: Readonly<Record<McpStepAccess, number>> = { read: 0, write: 1, delete: 2 };

export function storedMcpAccess(value: string | undefined): McpStepAccess | null {
  const access = (value ?? '').trim();
  return access === 'read' || access === 'write' || access === 'delete' ? access : null;
}

export function effectiveMcpAccess(stored: McpStepAccess | null, live: McpStepAccess): McpStepAccess {
  if (!stored) return live;
  return ACCESS_RANK[stored] >= ACCESS_RANK[live] ? stored : live;
}

export type McpStepRefusal = 'botWrite' | 'unconfirmedDelete';

export function mcpStepRefusal(stored: McpStepAccess | null, live: McpStepAccess, botRun: boolean): McpStepRefusal | null {
  const access = effectiveMcpAccess(stored, live);
  if (botRun && access !== 'read') return 'botWrite';
  if (access === 'delete' && stored !== 'delete') return 'unconfirmedDelete';
  return null;
}

export const MCP_OUTPUT_MAX_CHARS = 30_000;

export interface McpFlowToolField {
  name: string;
  type: string;
  required: boolean;
  options?: string[];
}

export interface McpFlowTool {
  name: string;
  title?: string;
  access: McpStepAccess;
  fields: McpFlowToolField[];
}

export type McpFlowToolsStatus = 'connected' | 'needsSignIn' | 'unavailable' | 'missing';

export interface McpFlowToolsRequest {
  serverId: string;
  connect?: boolean;
  tool?: string;
  args?: string;
}

export interface McpFlowToolsResult {
  status: McpFlowToolsStatus;
  tools: McpFlowTool[];
  selectedAccess?: McpStepAccess;
}

const MAX_FIELD_OPTIONS = 20;

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function schemaType(schema: Record<string, unknown>): string {
  const { type } = schema;
  if (typeof type === 'string') return type;
  if (Array.isArray(type)) return type.filter((part): part is string => typeof part === 'string').join('|');
  if (asObject(schema.properties)) return 'object';
  return '';
}

export function schemaFields(inputSchema: unknown): McpFlowToolField[] {
  const schema = asObject(inputSchema);
  const properties = asObject(schema?.properties);
  if (!schema || !properties) return [];
  const required = new Set(Array.isArray(schema.required) ? schema.required.filter((key): key is string => typeof key === 'string') : []);
  return Object.entries(properties).map(([name, raw]) => {
    const property = asObject(raw) ?? {};
    const options = Array.isArray(property.enum)
      ? property.enum.filter((value) => typeof value === 'string' || typeof value === 'number').slice(0, MAX_FIELD_OPTIONS).map(String)
      : [];
    return {
      name,
      type: schemaType(property),
      required: required.has(name),
      ...(options.length > 0 ? { options } : {}),
    };
  });
}

function emptyValue(type: string): unknown {
  const first = type.split('|')[0];
  if (first === 'number' || first === 'integer') return 0;
  if (first === 'boolean') return false;
  if (first === 'array') return [];
  if (first === 'object') return {};
  return '';
}

export function argumentsSkeleton(fields: readonly McpFlowToolField[]): string {
  const required = fields.filter((field) => field.required);
  if (required.length === 0) return '';
  return JSON.stringify(Object.fromEntries(required.map((field) => [field.name, emptyValue(field.type)])), null, 2);
}

export type McpArgumentsResult =
  | { ok: true; value: Record<string, unknown>; repaired: boolean }
  | { ok: false; reason: 'notJson' | 'notObject' };

const PLACEHOLDER = /\{\{([^}]+)\}\}/g;
const RAW_PREFIX = '\u0000yobi-raw:';
const RAW_EXACT = /^\u0000yobi-raw:(\d+)\u0000$/;

function markBarePlaceholders(template: string): { text: string; names: string[] } {
  const names: string[] = [];
  let out = '';
  let quote: string | null = null;
  for (let i = 0; i < template.length; i++) {
    const ch = template[i];
    if (quote) {
      out += ch;
      if (ch === '\\') {
        out += template[i + 1] ?? '';
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === '{' && template[i + 1] === '{') {
      const end = template.indexOf('}}', i + 2);
      if (end > i + 2) {
        names.push(template.slice(i + 2, end).trim());
        out += JSON.stringify(`${RAW_PREFIX}${names.length - 1}\u0000`);
        i = end + 1;
        continue;
      }
    }
    out += ch;
  }
  return { text: out, names };
}

function rawValue(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return '';
  try {
    return JSON.parse(trimmed);
  } catch {
    return text;
  }
}

function fillValue(value: unknown, names: readonly string[], lookup: (name: string) => string): unknown {
  if (typeof value === 'string') {
    const raw = RAW_EXACT.exec(value);
    if (raw) return rawValue(lookup(names[Number(raw[1])] ?? ''));
    return value.replace(PLACEHOLDER, (_, name: string) => lookup(name.trim()));
  }
  if (Array.isArray(value)) return value.map((item) => fillValue(item, names, lookup));
  const object = asObject(value);
  if (!object) return value;
  return Object.fromEntries(Object.entries(object).map(([key, item]) => [
    key.replace(PLACEHOLDER, (_, name: string) => lookup(name.trim())),
    fillValue(item, names, lookup),
  ]));
}

export function interpolateMcpArguments(template: string, lookup: (name: string) => string): McpArgumentsResult {
  if (!template.trim()) return { ok: true, value: {}, repaired: false };
  const marked = markBarePlaceholders(template);
  const parsed = parseJsonLenient(marked.text);
  if (parsed === undefined) return { ok: false, reason: 'notJson' };
  const object = asObject(parsed.value);
  if (!object) return { ok: false, reason: 'notObject' };
  return { ok: true, value: fillValue(object, marked.names, lookup) as Record<string, unknown>, repaired: parsed.repaired };
}

export function parseMcpArguments(text: string): McpArgumentsResult {
  if (!text.trim()) return { ok: true, value: {}, repaired: false };
  const parsed = parseJsonLenient(text);
  if (parsed === undefined) return { ok: false, reason: 'notJson' };
  const object = asObject(parsed.value);
  return object ? { ok: true, value: object, repaired: parsed.repaired } : { ok: false, reason: 'notObject' };
}

export function missingRequiredArguments(args: Record<string, unknown>, fields: readonly McpFlowToolField[]): string[] {
  return fields.filter((field) => field.required && !Object.hasOwn(args, field.name)).map((field) => field.name);
}

export function blankRequiredArguments(args: Record<string, unknown>, fields: readonly McpFlowToolField[]): string[] {
  return fields.filter((field) => field.required && args[field.name] === '').map((field) => field.name);
}

export function unknownArguments(args: Record<string, unknown>, fields: readonly McpFlowToolField[]): string[] {
  if (fields.length === 0) return [];
  const known = new Set(fields.map((field) => field.name));
  return Object.keys(args).filter((name) => !known.has(name));
}

export function argumentsAreEmpty(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  const parsed = parseMcpArguments(trimmed);
  return parsed.ok && Object.keys(parsed.value).length === 0;
}

function foldServerName(text: string): string {
  return text.normalize('NFKC').trim().toLowerCase();
}

export function findStepServer<T extends Pick<McpServerView, 'id' | 'name' | 'commandName'>>(servers: readonly T[], ref: string): T | undefined {
  const wanted = ref.trim();
  if (!wanted) return undefined;
  const byId = servers.find((server) => server.id === wanted);
  if (byId || wanted === BUILTIN_LYRICS_SERVER_ID) return byId;
  const folded = foldServerName(wanted.replace(/^\//, ''));
  const matches = servers.filter((server) => foldServerName(server.name) === folded || foldServerName(server.commandName ?? '') === folded);
  return matches.length === 1 ? matches[0] : undefined;
}
