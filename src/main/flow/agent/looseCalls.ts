import { AGENT_HELP_TOOL } from '../../../shared/agentStepLabel';
import { parseWholeObject } from '../../../shared/llmJsonWhole';

export const RUN_LEVEL_FIELDS = ['thought', 'plan', 'plan_done', 'planDone', 'steps_needed', 'stepsNeeded', 'intent'] as const;

const ENVELOPE_ACTIONS = new Set(['call_tool', 'call_tools', 'call_mcp', 'ask_user', 'deliver', 'finish']);

const OUTSIDE = new Set<string>(['doing', ...RUN_LEVEL_FIELDS]);
const CALL_FIELDS = new Set<string>([...OUTSIDE, 'action', 'server', 'name', 'tool', 'arguments', 'confirm', 'typed']);
const WRAPPERS = ['config', 'params', 'parameters', 'args', 'input'] as const;

type Fields = Record<string, unknown>;

export function asFields(value: unknown): Fields | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Fields : null;
}

export function fieldsFrom(value: unknown): Fields | null {
  if (typeof value !== 'string') return asFields(value);
  return value.trim() ? parseWholeObject(value) : {};
}

export function notWholeError(field: string): string {
  return `The text in "${field}" is not one whole JSON object: it is cut off, broken, more than one object, or gives one field two values. Nothing was run. Send the whole call again with each field once, all in one JSON object.`;
}

export function sameValue(a: unknown, b: unknown): boolean {
  const text = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value) ?? '');
  return text(a) === text(b);
}

export function isNothing(value: unknown): boolean {
  return value === undefined || value === null;
}

export function givenTwice(inside: Fields, beside: Fields): string | null {
  const twice = (key: string): boolean => !OUTSIDE.has(key) && !isNothing(inside[key]) && !isNothing(beside[key]) && !sameValue(inside[key], beside[key]);
  return Object.keys(beside).find(twice) ?? null;
}

export function mergedFields(under: Fields, over: Fields): Fields {
  const all = { ...under, ...over };
  for (const key of Object.keys(under)) if (isNothing(over[key])) all[key] = under[key];
  return all;
}

export function givenTwiceError(key: string): string {
  return `"${key}" is given twice with different values, once among the arguments and once beside them. Nothing was run. Send the call again with each field once, all in one object.`;
}

export function toolWrittenAsAction(call: Fields): Fields | null {
  const { action, ...fields } = call;
  if (typeof action !== 'string' || !action.trim() || ENVELOPE_ACTIONS.has(action)) return null;
  if (typeof fields.server === 'string') return null;
  if (typeof fields.tool === 'string' && action.trim() !== AGENT_HELP_TOOL) return null;
  const { config: wrapped, ...beside } = fields;
  const inside = isNothing(wrapped) ? {} : fieldsFrom(wrapped);
  if (!inside || givenTwice(inside, beside) !== null) return { action: 'call_tool', ...beside, tool: action.trim(), config: inside ?? wrapped };
  const all = mergedFields(inside, beside);
  const outside: Fields = {};
  const config: Fields = {};
  for (const [key, value] of Object.entries(all)) (OUTSIDE.has(key) ? outside : config)[key] = value;
  return { action: 'call_tool', ...outside, tool: action.trim(), config };
}

export function withoutReplyFields(args: Fields, has: Fields): Fields {
  const kept = Object.entries(args).filter(([key]) => !OUTSIDE.has(key) || key in has);
  return kept.length === Object.keys(args).length ? args : Object.fromEntries(kept);
}

export function fieldsBeside(call: Fields): Fields {
  return Object.fromEntries(Object.entries(call).filter(([key, value]) => !CALL_FIELDS.has(key) && value !== undefined && value !== null));
}

export function isWrapper(key: string): boolean {
  return (WRAPPERS as readonly string[]).includes(key);
}
