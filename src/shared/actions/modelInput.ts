import { nearestName } from '../nearestName';
import { coerceString } from './coerce';
import { hasReference, readInteger } from './read';
import { actionDef } from './registry';
import type { ParamDef } from './types';

const MAX_ECHO_CHARS = 40;
const FLAG_VALUES = ['true', 'false'] as const;

export function echoName(text: string): string {
  return [...text.replace(/[^\p{L}\p{N}_.-]/gu, '')].slice(0, MAX_ECHO_CHARS).join('');
}

function takesReference(param: ParamDef): boolean {
  if (param.type.kind === 'flag') return param.type.afterReferences === true;
  return param.type.kind !== 'multi';
}

function foldedMember(value: string, values: readonly string[]): string | null {
  const folded = value.normalize('NFKC').toLowerCase();
  const hits = values.filter((member) => member.normalize('NFKC').toLowerCase() === folded);
  return hits.length === 1 ? hits[0]! : null;
}

export function checkModelConfig(
  type: string,
  config: Record<string, string>,
  ignored: Readonly<Record<string, string>>,
  allowedKeys: readonly string[],
  saved?: Readonly<Record<string, unknown>>,
): { config: Record<string, string>; error?: string } {
  const action = actionDef(type);
  if (!action) return { config };
  const before = saved ? Object.fromEntries(Object.entries(saved).map(([key, value]) => [key, coerceString(value)])) : undefined;
  const keptKeys = new Set(before ? Object.keys(config).filter((key) => key in before && before[key] === config[key]) : []);
  const ownKeys = new Set([...(action.formKeys ?? []), ...(action.retiredKeys ?? []), ...(action.builtinKeys ?? [])]);
  const writable = action.params.map((param) => param.key).filter((key) => allowedKeys.includes(key));
  for (const [key, value] of Object.entries(ignored)) {
    if (ownKeys.has(key) || value.trim() === '') continue;
    const near = nearestName(key, writable);
    if (near && (keptKeys.has(near) || (config[near] ?? '').trim() === '')) {
      return { config, error: `"${echoName(key)}" is not a field of "${type}". Did you mean "${near}"?` };
    }
  }
  const out = { ...config };
  for (const param of action.params) {
    const value = out[param.key] ?? '';
    if (keptKeys.has(param.key) || value.trim() === '' || (hasReference(value) && takesReference(param))) continue;
    if (param.type.kind === 'multi') {
      const members = value.normalize('NFKC').split(',').map((piece) => foldedMember(piece.trim(), (param.type as { values: readonly string[] }).values));
      if (members.some((member) => member === null)) {
        const choices = param.type.values.map((member) => `"${member}"`).join(', ');
        return { config, error: `"${param.key}" of "${type}" must be a comma-separated list of ${choices}.` };
      }
      out[param.key] = [...new Set(members)].join(',');
      continue;
    }
    if (param.type.kind === 'integer') {
      const { state } = readInteger(param, value);
      if (state === 'bad' || state === 'low' || state === 'high') {
        return { config, error: `"${param.key}" of "${type}" must be a whole number from ${param.type.min} to ${param.type.max}.` };
      }
      continue;
    }
    const values = param.type.kind === 'enum' ? param.type.values : param.type.kind === 'flag' ? FLAG_VALUES : null;
    if (!values || values.includes(value)) continue;
    const member = foldedMember(value, values);
    if (member) {
      out[param.key] = member;
      continue;
    }
    const choices = values.map((member) => `"${member}"`).join(', ');
    return { config, error: `"${param.key}" of "${type}" must be one of ${choices}.` };
  }
  const had = new Set((before ? action.check?.(before) ?? [] : []).map((issue) => `${issue.key}\u0000${issue.code}`));
  const unchanged = (key: string): boolean => before !== undefined && (before[key] ?? '') === (out[key] ?? '');
  const refused = action.check?.(out).find((issue) => !(unchanged(issue.key) && had.has(`${issue.key}\u0000${issue.code}`)));
  if (refused) return { config, error: `"${refused.key}" of "${type}": ${refused.problem}` };
  return { config: out };
}
