import { clampParsedInt, parseNumberField } from './numbers';
import type { ParamDef, ParamRead } from './types';

export function hasReference(text: string): boolean {
  return /\{\{[^}]+\}\}/.test(text);
}

export function integerType(def: ParamDef): Extract<ParamDef['type'], { kind: 'integer' }> {
  if (def.type.kind !== 'integer') throw new Error(`${def.key} is not an integer parameter`);
  return def.type;
}

export function readInteger(def: ParamDef, raw: unknown): ParamRead<number> {
  const { min, max, fallback } = integerType(def);
  const text = raw == null ? '' : String(raw).trim();
  if (hasReference(text)) return { raw: text, value: fallback, state: 'reference' };
  const n = parseNumberField(text);
  const value = clampParsedInt(n, fallback, min, max);
  if (text === '') return { raw: text, value, state: 'default' };
  if (n === null) return { raw: text, value, state: 'bad' };
  const whole = Math.floor(n);
  if (whole < min) return { raw: text, value, state: 'low' };
  if (whole > max) return { raw: text, value, state: 'high' };
  return { raw: text, value, state: 'ok' };
}

export function readFlag(def: ParamDef, raw: unknown): boolean {
  if (def.type.kind !== 'flag') throw new Error(`${def.key} is not a flag parameter`);
  return def.type.defaultOn ? raw !== 'false' : raw === 'true';
}

export function readEnum(def: ParamDef, raw: unknown): ParamRead<string> {
  if (def.type.kind !== 'enum') throw new Error(`${def.key} is not an enum parameter`);
  const { values, fallback } = def.type;
  if (raw != null && typeof raw !== 'string') return { raw: '', value: fallback, state: 'bad' };
  const text = raw ?? '';
  if (values.includes(text)) return { raw: text, value: text, state: 'ok' };
  if (text.trim() === '') return { raw: text, value: fallback, state: 'default' };
  if (hasReference(text)) return { raw: text, value: fallback, state: 'reference' };
  return { raw: text, value: fallback, state: 'bad' };
}
