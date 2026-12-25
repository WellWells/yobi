import type { FlowDefinition, FlowExecutionResult } from '../../shared/types';
import type { YobiApiKey } from '../../shared/yobiApi';
import { resolveRunInputs } from '../../shared/flowRunInputs';
import { shortcutRunnable } from '../../shared/flowAtComputer';

export interface FlowRunRequest {
  flow: unknown;
  inputs?: unknown;
}

export type FlowRunRefusal = 'unknown_flow' | 'not_runnable' | 'bad_values' | 'missing_values' | 'failed';

interface RefusedRun {
  ok: false;
  code: FlowRunRefusal;
  detail: string;
}

export type FlowRunReply = { ok: true; answer: string; flowId: string; flowName: string } | RefusedRun;

export type ApiFlowRun = (key: YobiApiKey, request: FlowRunRequest, signal: AbortSignal) => Promise<FlowRunReply>;

export interface ApiFlowRunDeps {
  flows: () => FlowDefinition[];
  keyNow: (id: string) => YobiApiKey | undefined;
  run: (flowId: string, context: Record<string, string>, signal: AbortSignal, may: () => boolean) => Promise<FlowExecutionResult>;
}

function fold(text: string): string {
  return text.normalize('NFKC').trim().toLowerCase();
}

const FAILED: RefusedRun = { ok: false, code: 'failed', detail: 'The flow did not finish. Yobi on the computer shows why.' };

const UNKNOWN: RefusedRun = {
  ok: false,
  code: 'unknown_flow',
  detail: 'This key may run no flow by that name. The flows a key may run are chosen in Yobi on the computer.',
};

function grantedFlow(key: YobiApiKey, wanted: unknown, flows: FlowDefinition[]): FlowDefinition | null {
  if (typeof wanted !== 'string' || !wanted.trim()) return null;
  const granted = flows.filter((flow) => key.flows?.includes(flow.id));
  const byId = granted.find((flow) => flow.id === wanted.trim());
  if (byId) return byId;
  const named = granted.filter((flow) => fold(flow.name) === fold(wanted));
  return named.length === 1 ? named[0] : null;
}

export function planFlowRun(
  key: YobiApiKey, request: FlowRunRequest, flows: FlowDefinition[],
): { ok: true; flow: FlowDefinition; context: Record<string, string> } | RefusedRun {
  const flow = grantedFlow(key, request.flow, flows);
  if (!flow) return UNKNOWN;
  if (!shortcutRunnable(flow)) {
    return { ok: false, code: 'not_runnable', detail: 'This flow acts on the computer, reads its clipboard, or runs only from a bot command, so a shortcut cannot run it.' };
  }
  const inputs = resolveRunInputs(flow, request.inputs);
  if (!inputs.ok) return { ok: false, code: 'bad_values', detail: inputs.error };
  if (inputs.missing.length > 0 || inputs.setupMissing > 0) {
    const keys = inputs.missing.map((variable) => `"${variable.key}"`).join(', ');
    return {
      ok: false,
      code: 'missing_values',
      detail: keys ? `This flow needs ${keys} for this run.` : 'This flow has a setting to fill in Yobi on the computer first.',
    };
  }
  return { ok: true, flow, context: inputs.context };
}

export function createApiFlowRun(deps: ApiFlowRunDeps): ApiFlowRun {
  return async (key, request, signal) => {
    const plan = planFlowRun(key, request, deps.flows());
    if (!plan.ok) return plan;
    const may = (): boolean => {
      const now = deps.keyNow(key.id);
      return now !== undefined && planFlowRun(now, { flow: plan.flow.id, inputs: request.inputs }, deps.flows()).ok;
    };
    const result = await deps.run(plan.flow.id, plan.context, signal, may).catch(() => null);
    if (!result?.success) return FAILED;
    return { ok: true, answer: (result.finalOutput ?? '').trim(), flowId: plan.flow.id, flowName: plan.flow.name };
  };
}

export function givenTo(key: YobiApiKey, reply: FlowRunReply): FlowRunReply {
  return reply.ok && !key.flows?.includes(reply.flowId) ? UNKNOWN : reply;
}
