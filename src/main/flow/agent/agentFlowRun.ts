import type { FlowDefinition, FlowExecutionResult } from '../../../shared/types';
import { resolveEditTarget } from '../flowEdit';
import type { FlowRef } from '../flowEdit';
import { sendLog } from '../../helpers';
import { maskSecrets } from './secretMask';
import { ownerOnlyReason, sensitiveTypesOf } from './agentFlowShared';
import type { FlowHold } from './agentFlowShared';
import { targetError } from './agentFlowEdit';
import { resolveRunInputs, sentInputs } from '../../../shared/flowRunInputs';
import { readsClipboard } from '../../../shared/flowAtComputer';
import type { FlowToolOutcome } from './agentFlowEdit';
import type { McpConfirmRequest } from './mcpAction';
import { sensitiveRows } from './sensitiveRows';
import { getLangCache, t } from '../../i18n';

export const RUN_FLOW_LINE = '- "run_flow": Run a saved flow once now, to test it (off ones too). config keys: "flow" (its name; omit for the last one in this chat); "inputs" (JSON object of values for this run only, by setting name; omit to use the saved ones) → returns: how the run went.';

export interface FlowRunToolContext {
  listFlows?: () => readonly FlowDefinition[];
  runFlow?: (flowId: string, inputs: Record<string, string>) => Promise<FlowExecutionResult>;
  recentFlows: readonly FlowRef[];
  confirm?: (request: McpConfirmRequest) => Promise<boolean>;
  hold?: FlowHold;
}

export const RUN_OUTPUT_PREVIEW_CHARS = 400;

function preview(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > RUN_OUTPUT_PREVIEW_CHARS ? `${flat.slice(0, RUN_OUTPUT_PREVIEW_CHARS)}…` : flat;
}

export function describeRun(flow: FlowDefinition, result: FlowExecutionResult): string {
  const name = `"${flow.name}"`;
  if (result.aborted) return `The test run of ${name} was stopped before it finished (${result.completedSteps} of ${result.totalSteps} steps ran).`;
  if (!result.success) {
    const reason = maskSecrets(result.error ?? 'unknown error', false);
    return `The test run of ${name} FAILED after ${result.completedSteps} of ${result.totalSteps} steps: ${reason}. Tell the user what failed and how to fix it; do not run it again unless they ask.`;
  }
  const lines = [`The test run of ${name} finished: all ${result.totalSteps} steps ran.${flow.enabled ? '' : ' The flow is still switched off; it runs by itself only once the user switches it on.'}`];
  if (result.softFailures) lines.push(`${result.softFailures} step(s) failed and were skipped: ${maskSecrets(result.softFailureError ?? '', false)}`.trim());
  const output = preview(maskSecrets(result.finalOutput ?? '', false));
  if (output) lines.push(`Last output: ${output}`);
  return lines.join('\n');
}

export function mayRunFromChat(flow: FlowDefinition, hold: FlowHold): boolean {
  const sensitive = sensitiveTypesOf(flow.steps.map((step) => String(step.type))).length > 0;
  if (!hold.owner) return !sensitive && !ownerOnlyReason(flow, hold);
  return !sensitive || flow.enabled;
}

export async function runRunFlowTool(config: Record<string, string>, ctx: FlowRunToolContext): Promise<FlowToolOutcome> {
  if (!ctx.listFlows || !ctx.runFlow) {
    return { observation: 'ERROR: This run cannot run flows. Tell the user to press Run in the flow editor.', status: 'error' };
  }
  const query = (config.flow ?? '').trim();
  const target = resolveEditTarget(query, ctx.listFlows(), ctx.recentFlows);
  if (target.kind !== 'found') return { observation: targetError(query, target, 'run_flow'), status: 'error' };
  const { flow } = target;

  if (ctx.hold && !mayRunFromChat(flow, ctx.hold)) {
    return {
      observation: `ERROR: "${flow.name}" has steps that act on the computer or read the owner's data, so it can only be test-run from Yobi on the computer. Tell the user that; do not try another way.`,
      status: 'error',
    };
  }

  if (ctx.hold && !ctx.hold.owner && (config.inputs ?? '').trim() && config.inputs.trim() !== '{}') {
    return { observation: 'ERROR: Only the owner can run a flow with values of their own; it can be test-run as saved (call "run_flow" without "inputs"). Nothing was run.', status: 'error' };
  }
  const inputs = resolveRunInputs(flow, config.inputs);
  if (!inputs.ok) return { observation: `ERROR: ${inputs.error} Nothing was run.`, status: 'error' };
  if (inputs.setupMissing > 0) {
    return {
      observation: `ERROR: "${flow.name}" has required settings that are still blank and can only be filled in the flow's settings in Yobi. Tell the user to fill them in there first. Nothing was run.`,
      status: 'error',
    };
  }
  if (inputs.missing.length > 0) {
    const asks = inputs.missing.map((variable) => `"${variable.key}" (${variable.question ?? variable.label})`).join(', ');
    return {
      observation: `ERROR: "${flow.name}" needs ${asks} before it can run. Ask the user with "ask_user", then call "run_flow" again with the answer in "inputs". Nothing was run.`,
      status: 'error',
    };
  }

  const sent = ctx.hold ? [] : sentInputs(flow, inputs.used.map(({ key }) => key));
  if (sent.length > 0) {
    const values = inputs.used.filter(({ key }) => sent.includes(key));
    const args = { flow: flow.name, ...Object.fromEntries(values.map(({ key, value }) => [key, value])) };
    const allowed = await ctx.confirm?.({
      kind: 'mcp', serverId: 'yobi', serverName: 'Yobi', toolName: 'run_flow', toolTitle: t(getLangCache(), 'agent.flow.run.confirmAction'),
      summary: t(getLangCache(), 'agent.flow.run.confirmSummary', { name: flow.name }),
      args, risk: 'external', forceAsk: true,
      rows: [...values.map(({ value }) => ({ key: 'content' as const, value })), ...sensitiveRows(args)],
    });
    if (!allowed) return { observation: `The user did not approve sending these words with "${flow.name}". Nothing was run. Do not try it another way.`, status: 'error' };
  }

  sendLog(`▶️ [Agent] test-running flow "${flow.name}"${inputs.used.length > 0 ? ` with ${inputs.used.length} value(s) for this run` : ''}`);
  const result = await ctx.runFlow(flow.id, inputs.context);
  const given = inputs.used.length > 0
    ? `\nThis run used: ${inputs.used.map(({ key, value }) => `${key} = ${JSON.stringify(maskSecrets(value.length > 80 ? `${value.slice(0, 80)}…` : value, false))}`).join('; ')}. The flow's saved settings are unchanged.`
    : '';
  return { observation: `${describeRun(flow, result)}${given}`, status: 'ok' };
}

export { readsClipboard };

export function onlyAtComputer(flow: FlowDefinition): boolean {
  return readsClipboard(flow) || !mayRunFromChat(flow, { owner: true });
}
