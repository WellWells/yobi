import type { FlowDefinition, TriggerType } from './types';
import { readsClipboard } from './flowAtComputer';
import { missingRequiredVariables } from './flowVariables';

export type FlowBatchSkipReason = 'disabled' | 'needsInput' | 'needsSetup' | 'busy' | 'atComputer';

const SELF_STARTING: ReadonlySet<TriggerType> = new Set<TriggerType>(['cron', 'manual', 'system']);

export interface FlowBatchSkip {
  flowId: string;
  reason: FlowBatchSkipReason;
}

export interface FlowBatchPlan {
  run: string[];
  skipped: FlowBatchSkip[];
}

export function startsOnItsOwn(flow: FlowDefinition): boolean {
  return [flow.trigger, ...(flow.extraTriggers ?? [])].some((trigger) => SELF_STARTING.has(trigger.type));
}

export function batchSkipReason(flow: FlowDefinition, busy: boolean, fromBrowser = false): FlowBatchSkipReason | null {
  if (!flow.enabled) return 'disabled';
  if (fromBrowser && readsClipboard(flow)) return 'atComputer';
  if (!startsOnItsOwn(flow)) return 'needsInput';
  if (missingRequiredVariables(flow).length > 0) return 'needsSetup';
  if (busy) return 'busy';
  return null;
}

export function planFlowBatch(flows: readonly FlowDefinition[], isBusy: (flowId: string) => boolean, fromBrowser = false): FlowBatchPlan {
  const run: string[] = [];
  const skipped: FlowBatchSkip[] = [];
  for (const flow of flows) {
    const reason = batchSkipReason(flow, isBusy(flow.id), fromBrowser);
    if (reason) skipped.push({ flowId: flow.id, reason });
    else run.push(flow.id);
  }
  return { run, skipped };
}

export interface FlowFolderRunState {
  folder: string;
  flowIds: string[];
  done: number;
  succeeded: string[];
  failed: string[];
  skipped: string[];
  currentFlowId?: string;
  finished: boolean;
  stopped: boolean;
}

export type FlowFolderRunStartResult =
  | { ok: true; state: FlowFolderRunState }
  | { ok: false; reason: 'running' | 'nothing' | 'unknownFolder' };
