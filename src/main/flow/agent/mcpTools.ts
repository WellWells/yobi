import { unwrapSelfLinksDeep } from '../../../shared/markdownLinkUnwrap';
import { didYouMean } from '../../../shared/nearestName';
import { connectorHoldsUserData, connectorOpensAnyAddress, connectorReadsPrivate } from '../../../shared/mcpCatalog';
import { isByokTargetUrl } from '../../../shared/types';
import { clipLine } from '../../../shared/textBudget';
import { promptCapFor } from '../../chat/conversationContext';
import { INSTRUCTION_EST, readPlanFields, readStepBudget, USER_DATA_MARKER } from './agentPrompts';
import { AGENT_HELP_TOOL, OPTS_MARKER } from './agentTools';
import { readIntent } from './actionGate';
import type { GoalIntent } from './actionGate';
import { readDoing } from './agentDoing';
import { resolveToolContract } from './contractRegistry';
import { toolNouns } from './mcpToolNouns';
import { withoutUnseen } from './shellApproval';
import { nameTokens, riskLabel } from './toolContracts';
import type { Validation } from './structuredLlm';
import { ALSO_NAMED, ENUM_ALIASES, lookupAlias } from '../../mcp/schemaAliases';
import type { McpTool, McpToolResult } from '../../mcp/mcpTypes';
import type { ConnectedServerTools } from '../../mcp/mcpRegistry';

export interface McpServerHandle {
  handle: string;
  serverId: string;
  serverName: string;
  userData: boolean;
  privateData: boolean;
  anyAddress: boolean;
  tools: McpTool[];
}

export interface McpRuntimeIndex {
  handles: McpServerHandle[];
  byHandle: Map<string, McpServerHandle>;
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'server';
}

export function buildMcpIndex(connected: ConnectedServerTools[]): McpRuntimeIndex {
  const handles: McpServerHandle[] = [];
  const used = new Set<string>();
  for (const server of connected) {
    if (server.tools.length === 0) continue;
    const base = slugify(server.serverName);
    let candidate = base;
    let n = 2;
    while (used.has(candidate)) candidate = `${base}-${n++}`;
    used.add(candidate);
    handles.push({
      handle: candidate,
      serverId: server.serverId,
      serverName: server.serverName,
      userData: connectorHoldsUserData(server.url),
      privateData: connectorReadsPrivate(server.serverId, server.url),
      anyAddress: connectorOpensAnyAddress(server.serverId, server.url),
      tools: server.tools,
    });
  }
  return { handles, byHandle: new Map(handles.map((h) => [h.handle, h])) };
}

function foldHandle(value: string): string {
  return value.trim().normalize('NFKC').toLowerCase();
}

export function findMcpServer(index: McpRuntimeIndex, written: string): McpServerHandle | undefined {
  const exact = index.byHandle.get(written);
  if (exact) return exact;
  const folded = foldHandle(written);
  if (!folded) return undefined;
  const matches = index.handles.filter((server) => foldHandle(server.handle) === folded);
  return matches.length === 1 ? matches[0] : undefined;
}

export function subIndex(index: McpRuntimeIndex, keep: (serverId: string) => boolean): McpRuntimeIndex {
  const handles = index.handles.filter((server) => keep(server.serverId));
  return { handles, byHandle: new Map(handles.map((h) => [h.handle, h])) };
}

export function hasMcpTools(index: McpRuntimeIndex): boolean {
  return index.handles.length > 0;
}

export function filterAgentServers(
  connected: readonly ConnectedServerTools[],
  servers: readonly { id: string; agentEnabled?: boolean }[],
): ConnectedServerTools[] {
  const allowed = new Set(servers.filter((s) => s.agentEnabled !== false).map((s) => s.id));
  return connected.filter((entry) => allowed.has(entry.serverId));
}

export function isWriteAutoApproved(
  servers: readonly { id: string; autoApproveWrites?: boolean }[],
  serverId: string,
): boolean {
  return servers.some((s) => s.id === serverId && s.autoApproveWrites === true);
}

function toolLabel(tool: McpTool, serverId: string): string {
  return riskLabel(resolveToolContract(serverId, tool).risk({}));
}

const SCRATCH_OVERHEAD = 380;
const SAFETY_MARGIN = 1_200;
const MCP_MIN_BUDGET = 1_000;
const BYOK_CATALOG_BUDGET = 40_000;

export const MCP_SCRATCH_RESERVE_SLOTS = 1;

export function mcpScratchReserveChars(scratchSlots: number, observationLimit: number): number {
  return scratchSlots * (observationLimit + SCRATCH_OVERHEAD);
}

export function mcpCatalogBudgetChars(
  providerUrl: string,
  builtinCatalogLen: number,
  goalLen: number,
  scratchSlots: number,
  observationLimit: number,
  historyLen = 0,
): number {
  if (isByokTargetUrl(providerUrl)) return BYOK_CATALOG_BUDGET;
  const cap = promptCapFor(providerUrl);
  const scratchCost = mcpScratchReserveChars(scratchSlots, observationLimit);
  const budget = cap - INSTRUCTION_EST - builtinCatalogLen - goalLen - historyLen - scratchCost - SAFETY_MARGIN;
  return budget < MCP_MIN_BUDGET ? 0 : budget;
}

function firstSentence(text: string): string {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  const dot = trimmed.indexOf('. ');
  const sentence = dot > 0 ? trimmed.slice(0, dot + 1) : trimmed;
  return sentence.length > 130 ? `${sentence.slice(0, 129)}…` : sentence;
}

const MAX_ARGS_SHOWN = 12;

function argSummary(schema: McpTool['inputSchema']): string {
  const props = schema?.properties;
  if (!props || typeof props !== 'object') return 'none';
  const required = new Set(Array.isArray(schema?.required) ? schema.required : []);
  const keys = Object.keys(props);
  if (keys.length === 0) return 'none';
  const shown = keys.slice(0, MAX_ARGS_SHOWN).map((k) => (required.has(k) ? `${k}*` : k));
  if (keys.length > MAX_ARGS_SHOWN) shown.push('…');
  return shown.join(', ');
}

function renderToolLine(tool: McpTool, serverId: string): string {
  const rw = toolLabel(tool, serverId);
  const desc = firstSentence(tool.description ?? '');
  return `- ${tool.name} (${rw}): ${desc} args: ${argSummary(tool.inputSchema)}`;
}

const BRIEF_DESC_LIMITS = [72, 48, 32] as const;
const BRIEF_ARGS_SHOWN = 4;

function renderBriefToolLine(tool: McpTool, serverId: string, descLimit: number): string {
  const rw = toolLabel(tool, serverId);
  const schema = tool.inputSchema;
  const props = schema?.properties;
  const keyCount = props && typeof props === 'object' ? Object.keys(props).length : 0;
  const required = Array.isArray(schema?.required) ? schema.required : [];
  const shown = required.slice(0, BRIEF_ARGS_SHOWN);
  const args = shown.length > 0 ? ` args: ${shown.map((key) => `${String(key)}*`).join(', ')}` : '';
  const opts = keyCount > shown.length ? ` ${OPTS_MARKER}` : '';
  return `- ${tool.name} (${rw}): ${clipLine(tool.description ?? '', descLimit)}${args}${opts}`;
}

export interface McpCatalogFill {
  text: string;
  includedCount: number;
  omitted: number;
  brief: boolean;
}

interface CatalogBlock {
  serverId: string;
  handle: string;
  header: string;
  lines: string[];
  tools: readonly McpTool[];
  used: number;
  next: number;
}

function tailLine(handle: string, hidden: number): string {
  return `  …and ${hidden} more tool(s) on [${handle}] — call "${AGENT_HELP_TOOL}" with that handle for the full list.`;
}

export const TAIL_LINE_MAX = 160;

function fillCatalog(
  index: McpRuntimeIndex,
  budgetChars: number,
  render: (tool: McpTool, serverId: string) => string,
): Omit<McpCatalogFill, 'brief'> {
  const blocks: CatalogBlock[] = index.handles.map((server) => ({
    serverId: server.serverId,
    handle: server.handle,
    header: `[${server.handle}] ${server.serverName}${server.userData ? ` ${USER_DATA_MARKER}` : ''}:`,
    lines: [],
    tools: server.tools,
    used: 0,
    next: 0,
  }));
  if (blocks.length === 0) return { text: '', includedCount: 0, omitted: 0 };

  const take = (block: CatalogBlock, limit: number): void => {
    while (block.next < block.tools.length) {
      const line = render(block.tools[block.next], block.serverId);
      const cost = line.length + 1 + (block.lines.length === 0 ? block.header.length + 1 : 0);
      if (block.used + cost > limit) return;
      if (block.lines.length === 0) block.lines.push(block.header);
      block.lines.push(line);
      block.used += cost;
      block.next += 1;
    }
  };

  const spent = (): number => blocks.reduce((sum, block) => sum + block.used, 0);
  const share = Math.floor(budgetChars / blocks.length);
  for (const block of blocks) take(block, share);
  for (const block of blocks) take(block, block.used + (budgetChars - spent()));

  const lines = blocks.flatMap((block) => {
    const hidden = block.tools.length - block.next;
    if (hidden === 0) return block.lines;
    return [...block.lines, tailLine(block.handle, hidden)];
  });
  const includedCount = spentTools(blocks);
  const omitted = blocks.reduce((sum, block) => sum + (block.tools.length - block.next), 0);
  return { text: lines.join('\n'), includedCount, omitted };
}

function spentTools(blocks: readonly CatalogBlock[]): number {
  return blocks.reduce((sum, block) => sum + block.next, 0);
}

const SUMMARY_SAMPLE = 4;

function sampleToolNames(tools: readonly McpTool[], count: number): string[] {
  if (tools.length <= count) return tools.map((tool) => tool.name);
  const step = (tools.length - 1) / (count - 1);
  return Array.from({ length: count }, (_unused, index) => tools[Math.round(index * step)].name);
}

export function buildMcpSummary(index: McpRuntimeIndex): string {
  return index.handles.map((server) => {
    const marker = server.userData ? ` ${USER_DATA_MARKER}` : '';
    const names = sampleToolNames(server.tools, SUMMARY_SAMPLE).join(', ');
    const nouns = toolNouns(server.tools, server.serverName);
    const covers = nouns.length > 0 ? `; covers: ${nouns.join(', ')}` : '';
    return `- [${server.handle}] ${server.serverName}${marker} — ${server.tools.length} tools${covers}; e.g. ${names} — call "${AGENT_HELP_TOOL}" with "${server.handle}" for the full list.`;
  }).join('\n');
}

export function buildMcpCatalog(
  index: McpRuntimeIndex,
  budgetChars: number,
): McpCatalogFill {
  const full = fillCatalog(index, budgetChars, renderToolLine);
  if (full.omitted === 0) return { ...full, brief: false };

  let best = full;
  let bestIsBrief = false;
  for (const limit of BRIEF_DESC_LIMITS) {
    const attempt = fillCatalog(index, budgetChars, (tool, serverId) => renderBriefToolLine(tool, serverId, limit));
    if (attempt.includedCount > best.includedCount) {
      best = attempt;
      bestIsBrief = true;
    }
    if (attempt.omitted === 0) break;
  }
  return { ...best, brief: bestIsBrief };
}

export function describeMcpServer(
  index: McpRuntimeIndex,
  handle: string,
  budgetChars: number,
): string | null {
  const server = findMcpServer(index, handle);
  if (!server) return null;
  const single: McpRuntimeIndex = { handles: [server], byHandle: new Map([[server.handle, server]]) };
  const room = Math.max(0, budgetChars - TAIL_LINE_MAX);
  let last = '';
  for (const limit of BRIEF_DESC_LIMITS) {
    const attempt = fillCatalog(single, room, (tool, serverId) => renderBriefToolLine(tool, serverId, limit));
    last = attempt.text;
    if (attempt.omitted === 0) return attempt.text;
  }
  return last;
}

export function describeMcpTool(
  index: McpRuntimeIndex,
  wanted: string,
  serverListBudget = 0,
): string | null {
  const raw = wanted.trim();
  if (!raw) return null;
  const colon = raw.indexOf(':');
  if (colon > 0) {
    const server = findMcpServer(index, raw.slice(0, colon));
    const tool = server?.tools.find((t) => t.name === raw.slice(colon + 1));
    if (server && tool) return `${renderToolLine(tool, server.serverId)}${schemaHint(tool)}`;
  }
  if (serverListBudget > 0 && findMcpServer(index, raw)) {
    return describeMcpServer(index, raw, serverListBudget);
  }
  const matches = index.handles.flatMap((server) => server.tools
    .filter((tool) => tool.name === raw)
    .map((tool) => ({ handle: server.handle, serverId: server.serverId, tool })));
  if (matches.length === 1) return `${renderToolLine(matches[0].tool, matches[0].serverId)}${schemaHint(matches[0].tool)}`;
  if (matches.length > 1) {
    const servers = matches.map((match) => `"${match.handle}:${raw}"`).join(', ');
    return `ERROR: "${raw}" exists on more than one server — ask again as one of: ${servers}.`;
  }
  return null;
}

export const MCP_SCHEMA_HINT_BUDGET = 1_200;
const SCHEMA_DESC_LIMITS = [140, 80, 40] as const;
const MAX_ENUM_VALUES = 12;
const MAX_NESTED_KEYS = 8;
const MAX_SPEC_DEPTH = 2;

type JsonSchema = Record<string, unknown>;

function asSchema(value: unknown): JsonSchema | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonSchema) : null;
}

function enumSpec(values: readonly unknown[]): string {
  const shown = values.slice(0, MAX_ENUM_VALUES).map((v) => (typeof v === 'string' ? v : JSON.stringify(v)));
  if (values.length > MAX_ENUM_VALUES) shown.push('…');
  return `one of: ${shown.join('|')}`;
}

function fixedValue(raw: unknown): string | null {
  const schema = asSchema(raw);
  if (!schema) return null;
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  return Array.isArray(schema.enum) && schema.enum.length === 1 ? JSON.stringify(schema.enum[0]) : null;
}

function objectSpec(schema: JsonSchema): string {
  const props = asSchema(schema.properties);
  const keys = props ? Object.keys(props) : [];
  if (keys.length === 0) return 'object';
  const required = new Set(Array.isArray(schema.required) ? schema.required.map(String) : []);
  const shown = keys.slice(0, MAX_NESTED_KEYS).map((key) => {
    const name = required.has(key) ? `${key}*` : key;
    const fixed = fixedValue(props?.[key]);
    return fixed ? `${name}=${fixed}` : name;
  });
  if (keys.length > MAX_NESTED_KEYS) shown.push('…');
  return `object{${shown.join(', ')}}`;
}

function typeSpec(raw: unknown, depth = 0): string {
  const schema = asSchema(raw);
  if (!schema) return 'any';
  if (Array.isArray(schema.enum) && schema.enum.length > 0) return enumSpec(schema.enum);
  if (schema.const !== undefined) return `= ${JSON.stringify(schema.const)}`;

  const variants = schema.anyOf ?? schema.oneOf;
  if (Array.isArray(variants) && variants.length > 0) {
    if (depth >= MAX_SPEC_DEPTH) return 'any';
    return [...new Set(variants.map((variant) => typeSpec(variant, depth + 1)))].join(' | ');
  }

  const type = Array.isArray(schema.type) ? schema.type.map(String).join('|') : schema.type;
  if (type === 'array') return depth >= MAX_SPEC_DEPTH ? 'array' : `array<${typeSpec(schema.items, depth + 1)}>`;
  if (type === 'object') return depth >= MAX_SPEC_DEPTH ? 'object' : objectSpec(schema);
  return typeof type === 'string' && type.length > 0 ? type : 'any';
}

interface SchemaEntry {
  head: string;
  desc: string;
}

function schemaEntries(schema: JsonSchema): SchemaEntry[] {
  const props = asSchema(schema.properties);
  if (!props) return [];
  const required = (Array.isArray(schema.required) ? schema.required.map(String) : [])
    .filter((key) => Object.hasOwn(props, key));
  const requiredSet = new Set(required);
  const ordered = [...required, ...Object.keys(props).filter((key) => !requiredSet.has(key))];
  return ordered.map((key) => {
    const prop = asSchema(props[key]);
    const desc = typeof prop?.description === 'string' ? prop.description.replace(/\s+/g, ' ').trim() : '';
    return { head: `- ${key}${requiredSet.has(key) ? '*' : ''} (${typeSpec(prop)})`, desc };
  });
}

function withDesc(entry: SchemaEntry, limit: number): string {
  if (limit <= 0 || !entry.desc) return entry.head;
  const desc = entry.desc.length > limit ? `${entry.desc.slice(0, limit - 1)}…` : entry.desc;
  return `${entry.head}: ${desc}`;
}

function fitDescriptions(entries: readonly SchemaEntry[], budget: number): string {
  for (const limit of SCHEMA_DESC_LIMITS) {
    const text = entries.map((entry) => withDesc(entry, limit)).join('\n');
    if (text.length <= budget) return text;
  }
  const lines = entries.map((entry) => entry.head);
  let used = lines.join('\n').length;
  const narrowest = SCHEMA_DESC_LIMITS[SCHEMA_DESC_LIMITS.length - 1];
  for (let i = 0; i < entries.length; i++) {
    const widened = withDesc(entries[i], narrowest);
    const growth = widened.length - lines[i].length;
    if (used + growth > budget) continue;
    lines[i] = widened;
    used += growth;
  }
  return lines.join('\n');
}

function dropOverflow(entries: readonly SchemaEntry[], budget: number): string {
  const footerCost = `\n(+${entries.length} more argument(s) omitted.)`.length;
  const kept: string[] = [];
  let used = 0;
  for (const entry of entries) {
    if (used + entry.head.length + 1 + footerCost > budget) break;
    kept.push(entry.head);
    used += entry.head.length + 1;
  }
  const omitted = entries.length - kept.length;
  return omitted === 0 ? kept.join('\n') : `${kept.join('\n')}\n(+${omitted} more argument(s) omitted.)`;
}

export function schemaHint(tool: McpTool): string {
  const schema = asSchema(tool.inputSchema);
  if (!schema) return '';
  const entries = schemaEntries(schema);
  if (entries.length === 0) return `\nInput schema for ${tool.name}: no arguments.`;

  const header = `\nInput schema for ${tool.name} (* = required):\n`;
  const budget = MCP_SCHEMA_HINT_BUDGET - header.length;
  const heads = entries.map((entry) => entry.head).join('\n');
  return header + (heads.length > budget ? dropOverflow(entries, budget) : fitDescriptions(entries, budget));
}

const ARGUMENT_ERROR = /\b(invalid|validation|unrecognized|malformed)|\b(required|expected|missing|unknown)\b.{0,40}\b(argument|arguments|param|parameter|parameters|field|property|input|option|value)\b/i;

export function isArgumentError(text: string): boolean {
  return ARGUMENT_ERROR.test(text);
}

export function validateMcpArguments(tool: McpTool, args: Record<string, unknown>): { ok: boolean; error?: string } {
  const raw = tool.inputSchema?.required;
  const required = Array.isArray(raw) ? raw : [];
  const missing = required.filter((key) => {
    const value = (args ?? {})[key];
    return value === undefined || value === null;
  });
  if (missing.length > 0) return { ok: false, error: `Missing required argument(s): ${missing.join(', ')}` };
  const invalid = enumMismatch(tool, args ?? {});
  if (invalid) return { ok: false, error: invalid };
  return { ok: true };
}

function holdsWords(outer: readonly string[], inner: readonly string[]): boolean {
  if (inner.length === 0) return false;
  for (let i = 0; i + inner.length <= outer.length; i++) {
    if (inner.every((word, j) => outer[i + j] === word)) return true;
  }
  return false;
}

function isAbsent(value: unknown): boolean {
  return value === undefined || value === null;
}

function nameKey(name: string): string {
  return nameTokens(name).join('_');
}

function declaredNames(props: JsonSchema, args: Record<string, unknown>): Record<string, unknown> {
  let out: Record<string, unknown> | null = null;
  for (const [prop, spec] of Object.entries(props)) {
    const names = asSchema(spec)?.[ALSO_NAMED];
    if (!Array.isArray(names) || !isAbsent((out ?? args)[prop])) continue;
    const wanted = new Set(names.filter((name): name is string => typeof name === 'string').map(nameKey));
    const sent = Object.keys(out ?? args).filter((key) => !(key in props) && !isAbsent((out ?? args)[key]) && wanted.has(nameKey(key)));
    if (sent.length !== 1) continue;
    out ??= { ...args };
    out[prop] = out[sent[0]];
    delete out[sent[0]];
  }
  return out ?? args;
}

export function canonicalArgumentNames(tool: McpTool, sent: Record<string, unknown>): Record<string, unknown> {
  if (!sent) return sent;
  const props = asSchema(tool.inputSchema?.properties) ?? {};
  const args = declaredNames(props, sent);
  const raw = tool.inputSchema?.required;
  if (!Array.isArray(raw)) return args;
  const missing = raw.filter((key): key is string => typeof key === 'string' && isAbsent(args[key]));
  if (missing.length === 0) return args;
  const unknown = Object.keys(args).filter((key) => !(key in props) && !isAbsent(args[key]));
  const held = (key: string) => missing.filter((want) => holdsWords(nameTokens(key), nameTokens(want)));
  let out: Record<string, unknown> | null = null;
  for (const want of missing) {
    const candidates = unknown.filter((key) => held(key).includes(want));
    if (candidates.length !== 1 || held(candidates[0]).length !== 1) continue;
    out ??= { ...args };
    out[want] = out[candidates[0]];
    delete out[candidates[0]];
  }
  return out ?? args;
}

function enumKey(value: string): string {
  return value.normalize('NFKC').toLowerCase();
}

function enumAlias(spec: JsonSchema | null, value: string, allowed: readonly unknown[]): string | null {
  const aliases = asSchema(spec?.[ENUM_ALIASES]);
  const hit = aliases ? lookupAlias(aliases, value) : null;
  return hit !== null && allowed.includes(hit) ? hit : null;
}

export function canonicalEnumArguments(tool: McpTool, args: Record<string, unknown>): Record<string, unknown> {
  const props = asSchema(tool.inputSchema?.properties);
  if (!props || !args) return args;
  let out: Record<string, unknown> | null = null;
  for (const [key, value] of Object.entries(args)) {
    const spec = asSchema(props[key]);
    const allowed = spec?.enum;
    if (typeof value !== 'string' || !Array.isArray(allowed)) continue;
    if (allowed.some((option) => option === value)) continue;
    const matches = allowed.filter((option) => typeof option === 'string' && enumKey(option) === enumKey(value));
    const option = matches.length === 1 ? matches[0] : enumAlias(spec, value, allowed);
    if (option === null || matches.length > 1) continue;
    out ??= { ...args };
    out[key] = option;
  }
  return out ?? args;
}

export function canonicalBooleanArguments(tool: McpTool, args: Record<string, unknown>): Record<string, unknown> {
  const props = asSchema(tool.inputSchema?.properties);
  if (!props || !args) return args;
  let out: Record<string, unknown> | null = null;
  for (const [key, value] of Object.entries(args)) {
    if (typeof value !== 'string' || asSchema(props[key])?.type !== 'boolean') continue;
    const word = value.trim().toLowerCase();
    if (word !== 'true' && word !== 'false') continue;
    out ??= { ...args };
    out[key] = word === 'true';
  }
  return out ?? args;
}

export function canonicalArguments(tool: McpTool, args: Record<string, unknown>): Record<string, unknown> {
  return canonicalBooleanArguments(tool, canonicalEnumArguments(tool, canonicalArgumentNames(tool, unwrapSelfLinksDeep(args))));
}

function enumMismatch(tool: McpTool, args: Record<string, unknown>): string | null {
  const props = asSchema(tool.inputSchema?.properties);
  if (!props) return null;
  for (const [key, value] of Object.entries(args)) {
    const allowed = asSchema(props[key])?.enum;
    if (!Array.isArray(allowed) || allowed.length === 0) continue;
    if (value === undefined || value === null || typeof value === 'object') continue;
    if (allowed.some((option) => String(option) === String(value))) continue;
    return `Invalid value for "${key}": "${String(value)}" — ${enumSpec(allowed)}`;
  }
  return null;
}

export function formatMcpObservation(result: McpToolResult): string {
  const text = result.text || '(empty result)';
  return result.isError ? `ERROR: ${text}` : text;
}

export interface McpAction {
  thought: string;
  action: 'call_mcp';
  server: string;
  name: string;
  arguments: Record<string, unknown>;
  plan?: string[];
  planDone?: number[];
  stepsNeeded?: number;
  intent?: GoalIntent;
  doing?: string;
  confirm?: string;
}

export const MCP_CONFIRM_MAX = 300;

function readConfirm(obj: Record<string, unknown>): { confirm?: string } {
  if (typeof obj.confirm !== 'string') return {};
  const line = withoutUnseen(obj.confirm).replace(/\s+/g, ' ').trim().replace(/^(?:>\s*)+/, '');
  if (!line) return {};
  return { confirm: line.length > MCP_CONFIRM_MAX ? `${line.slice(0, MCP_CONFIRM_MAX - 1)}…` : line };
}

const TOOL_NAMES_IN_ERROR_MAX = 1_200;

function realToolNames(handle: McpRuntimeIndex['handles'][number]): string {
  const shown: string[] = [];
  let length = 0;
  for (const tool of handle.tools) {
    if (length + tool.name.length + 2 > TOOL_NAMES_IN_ERROR_MAX) break;
    shown.push(tool.name);
    length += tool.name.length + 2;
  }
  const hidden = handle.tools.length - shown.length;
  const more = hidden > 0 ? ` …and ${hidden} more — call "${AGENT_HELP_TOOL}" with "${handle.handle}" for the full list` : '';
  return ` Its tools: ${shown.join(', ')}${more}.`;
}

export function connectorNamedAsTool(index: McpRuntimeIndex | null, tool: unknown): string | undefined {
  if (!index || typeof tool !== 'string') return undefined;
  const written = tool.trim().replace(/^mcp:/i, '');
  if (!written) return undefined;
  const handle = findMcpServer(index, written);
  if (handle) {
    return `"${written}" is a connector, not a tool. Call it with "server": "${handle.handle}" and "name" set to one of its tools, with "arguments".${realToolNames(handle)}`;
  }
  const owners = index.handles.filter((h) => h.tools.some((t) => t.name === written));
  if (owners.length !== 1) return undefined;
  return `"${written}" is a tool on connector "${owners[0].handle}". Call it with "server": "${owners[0].handle}", "name": "${written}" and "arguments".`;
}

export function connectorCallFor(index: McpRuntimeIndex | null, call: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!index || typeof call.tool !== 'string') return undefined;
  const written = call.tool.trim().replace(/^mcp:/i, '');
  if (!written) return undefined;
  const handle = findMcpServer(index, written);
  const owners = handle ? [] : index.handles.filter((h) => h.tools.some((t) => t.name === written));
  const target = handle
    ? handle.tools.length === 1 ? { server: handle.handle, name: handle.tools[0].name } : undefined
    : owners.length === 1 ? { server: owners[0].handle, name: written } : undefined;
  if (!target) return undefined;
  const rest = { ...call };
  delete rest.tool;
  delete rest.config;
  return { ...rest, action: 'call_mcp', ...target, arguments: call.config };
}

export function validateMcpAction(obj: Record<string, unknown>, index: McpRuntimeIndex): Validation<McpAction> {
  const thought = typeof obj.thought === 'string' ? obj.thought : '';
  const server = typeof obj.server === 'string' ? obj.server.trim() : '';
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';

  const handle = findMcpServer(index, server);
  if (!handle) {
    return { ok: false, error: `"server" must be one of: ${index.handles.map((h) => `"${h.handle}"`).join(', ')}. Got "${server}".` };
  }
  if (!handle.tools.some((tool) => tool.name === name)) {
    return { ok: false, error: `"name" must be a tool on server "${handle.handle}". Got "${name}".${realToolNames(handle)}${didYouMean(name, handle.tools.map((tool) => tool.name))}` };
  }
  const rawArgs = obj.arguments;
  const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? (rawArgs as Record<string, unknown>) : {};
  return {
    ok: true,
    value: {
      thought, action: 'call_mcp', server: handle.handle, name, arguments: args,
      ...readPlanFields(obj), ...readStepBudget(obj), ...readIntent(obj), ...readConfirm(obj), ...readDoing(obj, name),
    },
  };
}

export function resolveMcpTool(index: McpRuntimeIndex, server: string, name: string): { serverId: string; tool: McpTool } | undefined {
  const handle = findMcpServer(index, server);
  const tool = handle?.tools.find((t) => t.name === name);
  return handle && tool ? { serverId: handle.serverId, tool } : undefined;
}
