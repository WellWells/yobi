import type { MetricCounts, MetricOutcome, SkillType } from './types';
import type { FlowErrorReason } from './flowErrorReason';

export { FLOW_ERROR_REASONS, classifyFlowError } from './flowErrorReason';
export type { FlowErrorReason } from './flowErrorReason';

export type FlowStepOutcome = 'ok' | 'soft' | 'hard';

export interface FlowErrorSample {
  at: string;
  reason: FlowErrorReason;
  message: string;
}

export type FlowFailHours = Partial<Record<FlowErrorReason, Record<string, number>>>;

export interface FlowStepMetrics {
  type: SkillType;
  ok: number;
  soft: number;
  hard: number;
  reasons: Partial<Record<FlowErrorReason, number>>;
  durationMsTotal: number;
  durationRuns: number;
  samples: FlowErrorSample[];
  lastOkAt?: string;
  hours?: FlowFailHours;
}

export interface FlowLastRun {
  at: string;
  outcome: MetricOutcome;
  degraded?: true;
  message?: string;
}

export interface FlowTokens {
  input: number;
  output: number;
  runs: number;
}

export interface FlowRunMetrics {
  runs: MetricCounts;
  degraded: number;
  steps: Record<string, FlowStepMetrics>;
  tokens?: FlowTokens;
  last?: FlowLastRun;
  manual?: string[];
}

export interface FlowMetricsSnapshot {
  flows: Record<string, FlowRunMetrics>;
  daily: Record<string, Record<string, FlowRunMetrics>>;
  since: string;
  tokensSince: string;
  habitDismissed?: string[];
}

export const MAX_ERROR_SAMPLES = 3;
export const MAX_SAMPLE_CHARS = 200;
export const MAX_TRACKED_FLOWS = 200;
export const FLOW_METRICS_RETENTION_DAYS = 30;

export const METRIC_SILENT_STEP_TYPES: ReadonlySet<SkillType> = new Set<SkillType>([
  'end_loop',
  'end_if',
]);

export function zeroFlowStep(type: SkillType): FlowStepMetrics {
  return { type, ok: 0, soft: 0, hard: 0, reasons: {}, durationMsTotal: 0, durationRuns: 0, samples: [] };
}

export function zeroFlowRun(): FlowRunMetrics {
  return { runs: { success: 0, failure: 0, timeout: 0 }, degraded: 0, steps: {} };
}

export function emptyFlowMetrics(): FlowMetricsSnapshot {
  return { flows: {}, daily: {}, since: '', tokensSince: '' };
}

export function lastRunsOf(snapshot: FlowMetricsSnapshot): Record<string, FlowLastRun> {
  const result: Record<string, FlowLastRun> = {};
  for (const date of Object.keys(snapshot.daily).sort().reverse()) {
    for (const [flowId, flow] of Object.entries(snapshot.daily[date])) {
      if (flow.last && !(flowId in result)) result[flowId] = flow.last;
    }
  }
  return result;
}

export function topReason(reasons: Partial<Record<FlowErrorReason, number>>): FlowErrorReason | null {
  let best: FlowErrorReason | null = null;
  let bestCount = 0;
  for (const [reason, count] of Object.entries(reasons) as [FlowErrorReason, number][]) {
    if (count > bestCount) {
      best = reason;
      bestCount = count;
    }
  }
  return best;
}
