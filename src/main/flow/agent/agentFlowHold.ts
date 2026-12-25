import type { AgentPendingFlow, FlowDefinition } from '../../../shared/types';
import type { FlowRef } from '../flowEdit';
import { FlowAbortError } from '../runtime';
import { sendLog } from '../../helpers';
import { buildHoldReason, describeSavedEdit, describeSavedFlow, oneTimeMomentPassed, ownerOnlyReason } from './agentFlowShared';
import type { FlowHold, SavedFlowState } from './agentFlowShared';

export interface HeldFlowContext {
  saveFlow?: (flow: FlowDefinition) => Promise<FlowDefinition>;
  replaceFlow?: (flow: FlowDefinition) => Promise<FlowDefinition>;
  enableFlow?: (flowId: string) => Promise<FlowDefinition | null>;
  listFlows?: () => readonly FlowDefinition[];
  recentFlows?: FlowRef[];
  holdFlows?: FlowHold;
  signal?: AbortSignal;
}

function notStopped({ signal }: HeldFlowContext): void {
  if (signal?.aborted) throw new FlowAbortError();
}

export interface HeldFlowOutcome {
  observation: string;
  status: 'ok' | 'error';
}

function asSavedBy(flow: FlowDefinition, ctx: HeldFlowContext): FlowDefinition {
  return ctx.holdFlows?.owner === true ? flow : { ...flow, publicWebOnly: true };
}

async function commitBuild(pending: AgentPendingFlow, ctx: HeldFlowContext): Promise<HeldFlowOutcome> {
  if (!ctx.saveFlow) return { observation: 'ERROR: This run cannot save flows. Tell the user to save it from the desktop.', status: 'error' };
  const off = pending.off ?? (ctx.holdFlows ? buildHoldReason(pending.flow, pending.issues, ctx.holdFlows) : undefined);
  notStopped(ctx);
  let saved = await ctx.saveFlow(asSavedBy(pending.flow, ctx));
  const passed = !off && oneTimeMomentPassed(saved);
  let state: SavedFlowState = off ? { how: 'off', why: off } : { how: 'off', why: passed ? 'passed' : 'settings' };
  if (!off && !passed && ctx.enableFlow) {
    notStopped(ctx);
    const enabled = await ctx.enableFlow(saved.id);
    if (enabled?.enabled) {
      saved = enabled;
      state = { how: 'on' };
    }
  }
  ctx.recentFlows?.push({ id: saved.id, name: saved.name });
  sendLog(`🧩 [Agent] saved the approved flow "${saved.name}" (${state.how === 'on' ? 'on' : 'off'})`);
  return { observation: describeSavedFlow(saved, pending.issues, state), status: 'ok' };
}

async function commitEdit(pending: AgentPendingFlow, ctx: HeldFlowContext): Promise<HeldFlowOutcome> {
  const current = ctx.listFlows?.().find((flow) => flow.id === pending.flow.id);
  if (!current || !ctx.replaceFlow) {
    return { observation: 'ERROR: That flow no longer exists, so the change was not saved. Tell the user — do not build a new one unasked.', status: 'error' };
  }
  if (pending.baseUpdatedAt && current.updatedAt !== pending.baseUpdatedAt) {
    return {
      observation: `ERROR: "${current.name}" was saved again after this change was made, so the change was not saved over it. Call "edit_flow" again to make the change on the flow as it is now.`,
      status: 'error',
    };
  }
  const ownerPause = !pending.paused && pending.flow.enabled && ctx.holdFlows ? ownerOnlyReason(pending.flow, ctx.holdFlows) : undefined;
  notStopped(ctx);
  const saved = await ctx.replaceFlow(asSavedBy(ownerPause ? { ...pending.flow, enabled: false } : pending.flow, ctx));
  ctx.recentFlows?.push({ id: saved.id, name: saved.name });
  sendLog(`🧩 [Agent] saved the approved change to "${saved.name}"`);
  const diff = pending.diff ?? { added: [], removed: [], changed: [], trigger: false };
  const paused = pending.paused === true || ownerPause !== undefined;
  return { observation: describeSavedEdit(saved, diff, pending.issues, paused, ownerPause ?? pending.off), status: 'ok' };
}

export async function commitHeldFlow(pending: AgentPendingFlow, ctx: HeldFlowContext): Promise<HeldFlowOutcome> {
  try {
    return pending.mode === 'build' ? await commitBuild(pending, ctx) : await commitEdit(pending, ctx);
  } catch (err) {
    if (err instanceof FlowAbortError) throw err;
    return { observation: `ERROR: ${err instanceof Error ? err.message : String(err)}`, status: 'error' };
  }
}

export function isPendingFlow(value: unknown): value is AgentPendingFlow {
  if (!value || typeof value !== 'object') return false;
  const pending = value as Partial<AgentPendingFlow>;
  const flow = pending.flow as Partial<FlowDefinition> | undefined;
  return (pending.mode === 'build' || pending.mode === 'edit')
    && Boolean(flow) && typeof flow?.id === 'string' && typeof flow.name === 'string'
    && Array.isArray(flow.steps) && Boolean(flow.trigger) && Array.isArray(pending.issues);
}
