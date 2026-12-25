import type { FlowDefinition, FlowExecutionLog } from './types';

export const SENSITIVE_STEP_TYPES: ReadonlySet<string> = new Set<string>([
  'shell', 'run', 'js', 'browser_js', 'power', 'restart_app', 'file_delete',
]);

export const HELD_STEP_TYPES: ReadonlySet<string> = new Set<string>([...SENSITIVE_STEP_TYPES, 'file_write']);

export function readsClipboard(flow: FlowDefinition): boolean {
  return flow.steps.some(({ type, config }) => (type === 'clipboard' && config.action !== 'write')
    || Object.values(config).some((value) => /\{\{\s*clipboard\b/.test(value)));
}

export function stepLogForBrowsers(log: FlowExecutionLog, flow: FlowDefinition | undefined): FlowExecutionLog {
  if (!flow || !readsClipboard(flow)) return log;
  const { output: _output, ...rest } = log;
  return rest;
}

export function shortcutRunnable(flow: FlowDefinition): boolean {
  const triggers = [flow.trigger, ...(flow.extraTriggers ?? [])];
  if (triggers.every((trigger) => trigger.type === 'bot')) return false;
  if (!flow.enabled && flow.steps.some((step) => HELD_STEP_TYPES.has(String(step.type)))) return false;
  return !readsClipboard(flow) && !flow.steps.some((step) => SENSITIVE_STEP_TYPES.has(String(step.type)));
}
