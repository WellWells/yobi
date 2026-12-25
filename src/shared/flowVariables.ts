import type { BotPlatform, FlowDefinition, FlowVariable, FlowVariableOption, FlowVariableType } from './types';
import { FLOW_VARIABLE_TYPES, parseBotPlatform } from './types';
import { splitSymbols } from './flowListTerms';
import { plainNumber } from './ifCondition';

export const FLOW_VAR_PREFIX = 'var';

export const FLOW_VAR_KEY_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

function isFlowVariableType(value: unknown): value is FlowVariableType {
  return typeof value === 'string' && (FLOW_VARIABLE_TYPES as readonly string[]).includes(value);
}

function coerceString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

function sanitizeOptions(raw: unknown): FlowVariableOption[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const options: FlowVariableOption[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const value = coerceString(obj.value).trim();
    if (!value) continue;
    const label = coerceString(obj.label).trim();
    options.push({ value, label: label || value });
  }
  return options.length > 0 ? options : undefined;
}

function sanitizePickWriteKeys(raw: unknown): FlowVariable['pickWriteKeys'] {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const obj = raw as Record<string, unknown>;
  const keys: NonNullable<FlowVariable['pickWriteKeys']> = {};
  const title = coerceString(obj.title).trim();
  if (FLOW_VAR_KEY_RE.test(title)) keys.title = title;
  const link = coerceString(obj.link).trim();
  if (FLOW_VAR_KEY_RE.test(link)) keys.link = link;
  return keys.title || keys.link ? keys : undefined;
}

function repairVariableKey(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_]/g, '_');
  if (FLOW_VAR_KEY_RE.test(cleaned)) return cleaned;
  return `v_${cleaned}`;
}

function uniqueKey(key: string, taken: Set<string>): string {
  if (!taken.has(key)) return key;
  let n = 2;
  while (taken.has(`${key}_${n}`)) n++;
  return `${key}_${n}`;
}

function sanitizeVariable(raw: unknown): FlowVariable | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;

  const key = repairVariableKey(coerceString(obj.key));

  const type: FlowVariableType = isFlowVariableType(obj.type) ? obj.type : 'text';
  const variable: FlowVariable = {
    key,
    type,
    label: coerceString(obj.label).trim() || key,
    value: coerceString(obj.value),
  };

  const question = coerceString(obj.question).trim();
  if (question) variable.question = question;
  const hint = coerceString(obj.hint).trim();
  if (hint) variable.hint = hint;
  if (obj.required === true) variable.required = true;
  if (type === 'text' || type === 'url' || type === 'feed') {
    if (obj.multiline === true) variable.multiline = true;
    const placeholder = coerceString(obj.placeholder);
    if (placeholder) variable.placeholder = placeholder;
    const maxItems = coerceString(obj.maxItems).trim();
    if (type === 'text' && /^[1-9]\d*$/.test(maxItems)) variable.maxItems = maxItems;
  }

  if (type === 'select') {
    const options = sanitizeOptions(obj.options);
    if (options) variable.options = options;
  }
  if (type === 'number') {
    const min = coerceString(obj.min).trim();
    if (min) variable.min = min;
    const max = coerceString(obj.max).trim();
    if (max) variable.max = max;
  }

  if (obj.pickTarget === 'title' || obj.pickTarget === 'link' || obj.pickTarget === 'list') {
    variable.pickTarget = obj.pickTarget;
    const pickUrlKey = coerceString(obj.pickUrlKey).trim();
    if (pickUrlKey) variable.pickUrlKey = pickUrlKey;
    const writeKeys = sanitizePickWriteKeys(obj.pickWriteKeys);
    if (obj.pickTarget === 'list' && writeKeys) variable.pickWriteKeys = writeKeys;
  }
  if (obj.hiddenInSetup === true) variable.hiddenInSetup = true;
  if (type === 'chat') {
    const platformKey = coerceString(obj.platformKey).trim();
    if (FLOW_VAR_KEY_RE.test(platformKey)) variable.platformKey = platformKey;
  }

  return variable;
}

export function recipientPlatform(variable: FlowVariable, all: readonly FlowVariable[]): BotPlatform | 'auto' {
  if (!variable.platformKey) return 'auto';
  return parseBotPlatform(all.find((v) => v.key === variable.platformKey)?.value) ?? 'auto';
}

export function variableValuePatch(all: readonly FlowVariable[], key: string, value: string): Record<string, string> {
  const patch: Record<string, string> = { [key]: value };
  const current = all.find((v) => v.key === key)?.value ?? '';
  if (current === value) return patch;
  for (const v of all) {
    if (v.platformKey === key && v.value) patch[v.key] = '';
  }
  return patch;
}

export function sanitizeFlowVariables(raw: unknown): FlowVariable[] {
  if (!Array.isArray(raw)) return [];
  const taken = new Set<string>();
  const variables: FlowVariable[] = [];
  for (const item of raw) {
    const variable = sanitizeVariable(item);
    if (!variable) continue;
    variable.key = uniqueKey(variable.key, taken);
    taken.add(variable.key);
    variables.push(variable);
  }
  return variables;
}

export function isUnreadableNumber(variable: FlowVariable, value: string): boolean {
  return variable.type === 'number' && value.trim() !== '' && plainNumber(value) === null;
}

export function numberBound(raw: string | undefined): number | undefined {
  const bound = raw?.trim() ? Number(raw) : Number.NaN;
  return Number.isFinite(bound) ? bound : undefined;
}

export function isOutOfRange({ min, max }: Pick<FlowVariable, 'min' | 'max'>, number: number): boolean {
  return number < (numberBound(min) ?? -Infinity) || number > (numberBound(max) ?? Infinity);
}

export type SettingProblem = 'blank' | 'notNumber' | 'outOfRange' | 'tooMany';

export function settingProblem(variable: FlowVariable, value = variable.value): SettingProblem | null {
  if (!value.trim()) return variable.required ? 'blank' : null;
  if (isUnreadableNumber(variable, value)) return 'notNumber';
  if (variable.type === 'number' && isOutOfRange(variable, plainNumber(value) ?? 0)) return 'outOfRange';
  if (variable.maxItems && splitSymbols(value.replace(/[;；]/g, ',')).length > Number(variable.maxItems)) return 'tooMany';
  return null;
}

export function missingRequiredVariables(flow: FlowDefinition, runContext?: Readonly<Record<string, string>>): FlowVariable[] {
  return (flow.variables ?? []).filter((v) => {
    if (!v.required) return false;
    return settingProblem(v, runContext?.[`${FLOW_VAR_PREFIX}.${v.key}`] ?? v.value) !== null;
  });
}

export function cloneFlowVariables(variables: FlowVariable[] | undefined): FlowVariable[] | undefined {
  if (!variables) return undefined;
  return variables.map((v) => ({
    ...v,
    ...(v.options ? { options: v.options.map((o) => ({ ...o })) } : {}),
    ...(v.pickWriteKeys ? { pickWriteKeys: { ...v.pickWriteKeys } } : {}),
  }));
}
