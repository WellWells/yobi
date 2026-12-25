import { unwrapSelfLinksDeep } from '../../../shared/markdownLinkUnwrap';
import { fieldsBeside, fieldsFrom, givenTwice, givenTwiceError, isNothing, isWrapper, mergedFields, notWholeError, sameValue, withoutReplyFields } from './looseCalls';
import { nameTokens } from './toolContracts';
import { ALSO_NAMED, ENUM_ALIASES, JOINED_FROM, lookupAlias } from '../../mcp/schemaAliases';
import type { McpTool } from '../../mcp/mcpTypes';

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

function requiredSets(tool: McpTool): string[][] | null {
  const variants = tool.inputSchema?.anyOf;
  if (!Array.isArray(variants) || variants.length === 0) return null;
  const sets = variants.map((variant) => {
    const schema = asSchema(variant);
    return schema && Object.keys(schema).length === 1 && Array.isArray(schema.required) ? schema.required.map(String) : null;
  });
  return sets.every((set) => set !== null) ? sets as string[][] : null;
}

export function validateMcpArguments(tool: McpTool, args: Record<string, unknown>): { ok: boolean; error?: string } {
  const raw = tool.inputSchema?.required;
  const required = Array.isArray(raw) ? raw : [];
  const missing = required.filter((key) => {
    const value = (args ?? {})[key];
    return value === undefined || value === null;
  });
  if (missing.length > 0) return { ok: false, error: `Missing required argument(s): ${missing.join(', ')}` };
  const sets = requiredSets(tool);
  if (sets && !sets.some((set) => set.every((key) => !isNothing((args ?? {})[key])))) {
    return { ok: false, error: `Missing required argument(s): ${sets.map((set) => set.join(' and ')).join(', or ')}` };
  }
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

function nameKey(name: string): string {
  return nameTokens(name).join('_');
}

function joinedParts(names: unknown, sent: readonly string[], args: Record<string, unknown>): string | null {
  if (!Array.isArray(names)) return null;
  const order = names.map((name) => nameKey(String(name)));
  if (sent.some((key) => !order.includes(nameKey(key)) || typeof args[key] !== 'string')) return null;
  return [...sent].sort((a, b) => order.indexOf(nameKey(a)) - order.indexOf(nameKey(b)))
    .map((key) => String(args[key]).trim())
    .reduce((whole, part) => (whole.includes(part) ? whole : part.includes(whole) ? part : whole + part), '');
}

function declaredNames(props: JsonSchema, args: Record<string, unknown>): Record<string, unknown> {
  let out: Record<string, unknown> | null = null;
  for (const [prop, spec] of Object.entries(props)) {
    const names = asSchema(spec)?.[ALSO_NAMED];
    if (!Array.isArray(names) || !isNothing((out ?? args)[prop])) continue;
    const wanted = new Set(names.filter((name): name is string => typeof name === 'string').map(nameKey));
    const sent = Object.keys(out ?? args).filter((key) => !(key in props) && !isNothing((out ?? args)[key]) && wanted.has(nameKey(key)));
    const joined = sent.length > 1 ? joinedParts(asSchema(spec)?.[JOINED_FROM], sent, out ?? args) : null;
    if (sent.length !== 1 && !joined) continue;
    out ??= { ...args };
    out[prop] = joined ?? out[sent[0]];
    for (const key of sent) delete out[key];
  }
  return out ?? args;
}

export function canonicalArgumentNames(tool: McpTool, sent: Record<string, unknown>): Record<string, unknown> {
  if (!sent) return sent;
  const props = asSchema(tool.inputSchema?.properties) ?? {};
  const args = declaredNames(props, sent);
  const raw = tool.inputSchema?.required;
  if (!Array.isArray(raw)) return args;
  const missing = raw.filter((key): key is string => typeof key === 'string' && isNothing(args[key]));
  if (missing.length === 0) return args;
  const unknown = Object.keys(args).filter((key) => !(key in props) && !isNothing(args[key]));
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

export interface SentArguments {
  args: Record<string, unknown>;
  from?: string;
  unread?: string[];
}

export function sentArguments(tool: McpTool, call: Record<string, unknown>): { ok: true; value: SentArguments } | { ok: false; error: string } {
  const props = asSchema(tool.inputSchema?.properties) ?? {};
  const beside = fieldsBeside(call);
  let args: Record<string, unknown> = {};
  let from: string | undefined;
  for (const place of ['arguments', ...Object.keys(beside).filter((key) => isWrapper(key) && !(key in props))]) {
    const written = place === 'arguments' ? call.arguments : beside[place];
    delete beside[place];
    if (isNothing(written) || (Array.isArray(written) && written.length === 0)) continue;
    const read = fieldsFrom(written);
    if (!read) return { ok: false, error: notWholeError(place) };
    if (Object.keys(read).length === 0) continue;
    const twice = givenTwice(args, read) ?? givenUnderTwoNames(props, args, read);
    if (twice !== null) return { ok: false, error: givenTwiceError(twice) };
    args = mergedFields(args, withoutReplyFields(read, props));
    if (place !== 'arguments') from = `"${place}"`;
  }
  const twice = givenTwice(args, beside) ?? givenUnderTwoNames(props, args, beside);
  if (twice !== null) return { ok: false, error: givenTwiceError(twice) };
  const whole = canonicalArgumentNames(tool, mergedFields(beside, args));
  const left = Object.keys(beside).filter((key) => isNothing(args[key]));
  const taken = left.filter((key) => key in props || !(key in whole));
  const unread = left.filter((key) => !taken.includes(key) && key !== 'memory');
  return {
    ok: true,
    value: {
      args: taken.length > 0 ? { ...args, ...Object.fromEntries(taken.map((key) => [key, beside[key]])) } : args,
      ...(taken.length > 0 ? { from: 'beside the call' } : from ? { from } : {}),
      ...(unread.length > 0 ? { unread } : {}),
    },
  };
}

function givenUnderTwoNames(props: JsonSchema, args: Record<string, unknown>, beside: Record<string, unknown>): string | null {
  const inside = declaredNames(props, args);
  const outside = declaredNames(props, beside);
  const together = declaredNames(props, { ...beside, ...args });
  const differs = (prop: string): boolean => !isNothing(inside[prop]) && !isNothing(outside[prop]) && !sameValue(inside[prop], outside[prop]);
  const joined = (prop: string): boolean => isNothing(args[prop]) && isNothing(beside[prop]) && !isNothing(together[prop]);
  return Object.keys(props).find((prop) => differs(prop) && !joined(prop)) ?? null;
}

function listsItsArguments(schema: JsonSchema): boolean {
  if (schema.additionalProperties === true || asSchema(schema.additionalProperties) || schema.patternProperties || schema.$ref) return false;
  const parts = [schema.anyOf, schema.oneOf, schema.allOf].flatMap((list) => (Array.isArray(list) ? list : []));
  return parts.every((part) => {
    const inner = asSchema(part);
    return inner !== null && !inner.properties && !inner.$ref && !inner.anyOf && !inner.oneOf && !inner.allOf;
  });
}

export function unlistedArguments(tool: McpTool, args: Record<string, unknown>): string[] {
  const schema = asSchema(tool.inputSchema);
  const props = asSchema(schema?.properties);
  if (!schema || !props || !listsItsArguments(schema)) return [];
  return Object.keys(args).filter((key) => !(key in props) && !isNothing(args[key]));
}

export function unknownFields(tool: McpTool, unknown: readonly string[]): string {
  const has = Object.keys(asSchema(tool.inputSchema?.properties) ?? {}).join(', ');
  return `${tool.name} has no argument ${unknown.map((key) => `"${key}"`).join(', ')}. It takes: ${has || 'none'}.`;
}

export function notUsedNote(tool: McpTool, unknown: readonly string[]): string {
  if (unknown.length === 0) return '';
  const has = Object.keys(asSchema(tool.inputSchema?.properties) ?? {}).join(', ');
  return `NOT USED: ${unknown.map((key) => `"${key}"`).join(', ')}: ${tool.name} has no such argument and answered without it. It takes: ${has || 'none'}. If one of these is what you meant, call again with it; never answer as if yours had been applied.`;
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
