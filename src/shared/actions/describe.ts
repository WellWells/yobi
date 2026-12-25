import { fillTemplate } from '../fillTemplate';
import type { ActionDef, ParamDef } from './types';

const HOUR_MS = 3_600_000;

export function modelFieldDesc(def: ParamDef): string {
  const type = def.type;
  if (type.kind !== 'integer') return def.model;
  const hours = type.unit === 'ms' && type.max % HOUR_MS === 0
    ? ` = ${type.max / HOUR_MS} hour${type.max === HOUR_MS ? '' : 's'}`
    : '';
  return `${def.model} (default ${type.fallback}, max ${type.max}${hours})`;
}

export function specFieldsOf(action: ActionDef, facts: Readonly<Record<string, string>> = {}): { key: string; desc: string; required?: boolean }[] {
  return action.params.map((def) => ({
    key: def.key,
    desc: fillTemplate(modelFieldDesc(def), facts),
    ...(def.required ? { required: true } : {}),
  }));
}

function storedDefault(def: ParamDef): string {
  const type = def.type;
  if (type.kind === 'integer') return String(type.fallback);
  if (type.kind === 'enum') return type.fallback;
  if (type.kind === 'flag') return type.defaultOn ? 'true' : 'false';
  if (type.kind === 'multi') return '';
  return type.initial ?? '';
}

export function defaultConfigOf(action: ActionDef): Record<string, string> {
  return Object.fromEntries(action.params.map((def) => [def.key, storedDefault(def)]));
}
