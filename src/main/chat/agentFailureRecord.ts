import type { AgentRunFailureRecord } from '../../shared/types';
import { AgentRunError } from '../flow/agent/agentTools';
import { ByokFailure, ByokRefusal } from '../providers/byokCore';
import { WORKER_WINDOW_UNAVAILABLE } from '../workerWindowError';

export function agentFailureRecord(err: unknown, cancelled: boolean): AgentRunFailureRecord {
  if (cancelled) return { kind: 'cancelled' };
  if (err instanceof AgentRunError) return { kind: err.reason };
  if (err instanceof ByokRefusal) return { kind: 'byok_refused' };
  if (err instanceof ByokFailure) return { kind: 'byok', ...(err.status !== undefined ? { status: err.status } : {}) };
  if (!(err instanceof Error)) return { kind: 'error' };
  if (err.message === WORKER_WINDOW_UNAVAILABLE) return { kind: 'worker_unavailable' };
  return { kind: err.name && err.name !== 'Error' ? err.name : 'error' };
}
