import type { FlowDefinition, FlowVariable, FlowVariableType } from './types';
import { FLOW_VAR_PREFIX, isOutOfRange, missingRequiredVariables, settingProblem } from './flowVariables';
import { plainNumber } from './ifCondition';

const PER_RUN_TYPES: ReadonlySet<FlowVariableType> = new Set(['text', 'number', 'select', 'url', 'feed']);

const STEERING_STEP_TYPES: ReadonlySet<string> = new Set([
  'shell', 'run', 'js', 'browser_js', 'power', 'restart_app', 'clipboard', 'mcp', 'http', 'capture', 'share',
  'file_write', 'file_read', 'file_list', 'file_delete', 'file_download', 'email_send', 'calendar', 'mail_fetch',
  'line_read', 'telegram_read',
]);

const STEERING_FIELD = /^(?:chat_?ids?|platform|account|to|cc|bcc|recipients?|targets?|attachment\w*|path|folder|filename|file|dir|directory|command|code|script|args)$/i;

export type RunInputsResult =
  | {
    ok: true;
    context: Record<string, string>;
    used: Array<{ key: string; value: string }>;
    missing: FlowVariable[];
    setupMissing: number;
  }
  | { ok: false; error: string };

const CARRYING_STEP_TYPES: ReadonlySet<string> = new Set(['text', 'loop', 'random', 'translate', 'on_change', 'bot', 'line_send']);

const SENDING_STEP_TYPES: ReadonlySet<string> = new Set(['bot', 'line_send']);

function referencesOf(names: readonly string[]): RegExp {
  const any = names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp(`\\{\\{\\s*(?:${any})(?![A-Za-z0-9_])`);
}

type Uses = (index: number, value: unknown) => boolean;

function usesOf(flow: FlowDefinition, key: string): Uses {
  const everywhere = new Set([`${FLOW_VAR_PREFIX}.${key}`]);
  const inLoop = new Map<number, { end: number; name: string }>();
  const uses: Uses = (index, value) => {
    if (typeof value !== 'string') return false;
    const around = [...inLoop].filter(([start, { end }]) => index > start && index < end).map(([, { name }]) => name);
    return referencesOf([...everywhere, ...around]).test(value);
  };
  for (let found = true; found;) {
    const before = everywhere.size + inLoop.size;
    flow.steps.forEach((step, index) => {
      if (!CARRYING_STEP_TYPES.has(String(step.type)) || !Object.values(step.config ?? {}).some((value) => uses(index, value))) return;
      for (const name of [step.outputKey?.trim(), `${step.id}.output`]) if (name) everywhere.add(name);
      if (step.type === 'loop') inLoop.set(index, { end: loopEnd(flow, index), name: (step.config.loopVar ?? '').trim() || 'item' });
    });
    found = everywhere.size + inLoop.size > before;
  }
  return uses;
}

function loopEnd(flow: FlowDefinition, start: number): number {
  let depth = 0;
  for (let index = start; index < flow.steps.length; index++) {
    const type = String(flow.steps[index].type);
    if (type === 'loop') depth++;
    else if (type === 'end_loop' && --depth === 0) return index;
  }
  return flow.steps.length;
}

export function sentInputs(flow: FlowDefinition, keys: readonly string[]): string[] {
  return keys.filter((key) => {
    const used = usesOf(flow, key);
    return flow.steps.some((step, index) => SENDING_STEP_TYPES.has(String(step.type)) && Object.values(step.config ?? {}).some((value) => used(index, value)));
  });
}

function onlyContent(flow: FlowDefinition, variable: FlowVariable): boolean {
  const used = usesOf(flow, variable.key);
  if ((flow.variables ?? []).some((other) => other.platformKey === variable.key)) return false;
  return flow.steps.every((step, index) => Object.entries(step.config ?? {}).every(([field, value]) => (
    !used(index, value) || (!STEERING_STEP_TYPES.has(String(step.type)) && !STEERING_FIELD.test(field))
  )));
}

export function runInputsOf(flow: FlowDefinition): FlowVariable[] {
  return (flow.variables ?? []).filter((variable) => PER_RUN_TYPES.has(variable.type) && !variable.hiddenInSetup && onlyContent(flow, variable));
}

export function inputsEntry(flow: FlowDefinition): { inputs?: unknown[] } {
  const inputs = runInputsOf(flow).map((variable) => ({
    key: variable.key,
    label: variable.label,
    type: variable.type,
    ...(variable.required ? { required: true } : {}),
    ...(variable.options ? { options: variable.options.map((option) => option.value) } : {}),
    ...(variable.min !== undefined ? { min: variable.min } : {}),
    ...(variable.max !== undefined ? { max: variable.max } : {}),
    ...(variable.maxItems !== undefined ? { max_items: variable.maxItems } : {}),
  }));
  return inputs.length > 0 ? { inputs } : {};
}

function fold(value: string): string {
  return value.normalize('NFKC').trim().toLowerCase();
}

export function describeRunInputs(inputs: readonly FlowVariable[]): string {
  return inputs.map((variable) => `"${variable.key}" (${variable.label}${variable.required ? ', required' : ''})`).join(', ');
}

function echo(name: string): string {
  return name.replace(/[^\p{L}\p{N}_.\- ]/gu, '').slice(0, 40);
}

function readGiven(raw: unknown): Record<string, unknown> | string {
  if (raw === undefined || raw === null || raw === '') return {};
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch { }
    return '"inputs" must be a JSON object of setting name to value, like {"key": "value"}.';
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  return '"inputs" must be a JSON object of setting name to value, like {"key": "value"}.';
}

function valueOf(raw: unknown): string | null {
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw);
  return null;
}

function checked(variable: FlowVariable, value: string): { value: string } | { error: string } {
  const name = `"${variable.key}"`;
  if (variable.type === 'number') {
    const number = plainNumber(value);
    if (number === null) return { error: `${name} must be a plain number.` };
    if (isOutOfRange(variable, number)) {
      return { error: `${name} must be between ${variable.min ?? '-∞'} and ${variable.max ?? '∞'}.` };
    }
    return { value: value.trim() };
  }
  if (variable.type === 'select') {
    const options = variable.options ?? [];
    const hit = options.find((option) => fold(option.value) === fold(value)) ?? options.find((option) => fold(option.label) === fold(value));
    if (!hit) return { error: `${name} must be one of ${options.map((option) => `"${option.value}"`).join(', ')}.` };
    return { value: hit.value };
  }
  if (variable.type === 'url' || variable.type === 'feed') {
    let protocol = '';
    try { protocol = new URL(value.trim()).protocol; } catch { }
    if (protocol !== 'http:' && protocol !== 'https:') return { error: `${name} must be an http(s) link.` };
    return { value: value.trim() };
  }
  if (settingProblem(variable, value) === 'tooMany') return { error: `${name} takes at most ${variable.maxItems} item(s).` };
  return { value };
}

export function resolveRunInputs(flow: FlowDefinition, raw: unknown): RunInputsResult {
  const given = readGiven(raw);
  if (typeof given === 'string') return { ok: false, error: given };
  const settable = runInputsOf(flow);
  const all = flow.variables ?? [];
  const context: Record<string, string> = {};
  const used: Array<{ key: string; value: string }> = [];
  for (const [name, rawValue] of Object.entries(given)) {
    const wanted = fold(name);
    const exact = all.filter((variable) => variable.key === name.trim());
    const byKey = all.filter((variable) => fold(variable.key) === wanted);
    const byLabel = all.filter((variable) => fold(variable.label) === wanted);
    const fits = exact.length === 1 ? exact : byKey.length > 0 ? byKey : byLabel;
    if (fits.length > 1) {
      return { ok: false, error: `"${echo(name)}" fits more than one setting; name it by its key: ${describeRunInputs(fits.filter((variable) => settable.includes(variable)))}.` };
    }
    const target = fits[0];
    if (target && context[`${FLOW_VAR_PREFIX}.${target.key}`] !== undefined) {
      return { ok: false, error: `"${target.key}" was given twice; give it once.` };
    }
    if (!target || target.hiddenInSetup) {
      const offer = settable.length > 0 ? `It can set: ${describeRunInputs(settable)}.` : 'It has no settings that can be set for one run.';
      return { ok: false, error: `This flow has no setting "${echo(name)}". ${offer}` };
    }
    if (!settable.includes(target)) {
      return { ok: false, error: `"${target.key}" (${target.label}) is not set per run: the run uses its saved value. Change it in the flow's settings if it must differ.` };
    }
    const value = valueOf(rawValue);
    if (value === null) return { ok: false, error: `"${target.key}" must be a single value.` };
    const read = checked(target, value);
    if ('error' in read) return { ok: false, error: read.error };
    context[`${FLOW_VAR_PREFIX}.${target.key}`] = read.value;
    used.push({ key: target.key, value: read.value });
  }
  const missing = missingRequiredVariables(flow, context);
  const askable = missing.filter((variable) => settable.includes(variable));
  return { ok: true, context, used, missing: askable, setupMissing: missing.length - askable.length };
}
