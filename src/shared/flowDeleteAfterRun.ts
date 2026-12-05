import type { FlowDefinition, FlowExecutionResult } from './types';
import { resolveScheduleMode } from './flowScheduleCore';

export function deleteAfterRunAllowed(flow: Pick<FlowDefinition, 'trigger' | 'extraTriggers'>): boolean {
  return flow.trigger.type === 'cron'
    && resolveScheduleMode(flow.trigger) === 'once'
    && (flow.extraTriggers?.length ?? 0) === 0;
}

export function shouldDeleteAfterRun(
  flow: Pick<FlowDefinition, 'trigger' | 'extraTriggers'>,
  result: Pick<FlowExecutionResult, 'success' | 'aborted' | 'softFailures'>,
): boolean {
  return deleteAfterRunAllowed(flow)
    && flow.trigger.deleteAfterRun === true
    && result.success
    && !result.aborted
    && (result.softFailures ?? 0) === 0;
}
