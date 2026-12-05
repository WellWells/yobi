import type { AgentCommandResult, AgentRunState, MetricOutcome } from '../../shared/types';
import { classifyFailure } from '../metricsNormalize';

export function agentRunMetricOutcome(result: AgentCommandResult, state: AgentRunState): MetricOutcome | null {
  if (result.question) return null;
  if (result.success) return 'success';
  if (state.status === 'cancelled') return null;
  return classifyFailure(state.errorDetail ?? state.error ?? result.error);
}
