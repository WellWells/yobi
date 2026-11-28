import type { MetricCounts, MetricOutcome, SkillType } from './types';
import type { FlowErrorReason } from './flowErrorReason';

export { FLOW_ERROR_REASONS, classifyFlowError } from './flowErrorReason';
export type { FlowErrorReason } from './flowErrorReason';

/**
 * `soft` is a step that failed with `emitFailFlag` set: the executor records it `completed` and the
 * run still succeeds, so it needs its own bucket to be visible.
 */
export type FlowStepOutcome = 'ok' | 'soft' | 'hard';

export interface FlowErrorSample {
  /** ISO timestamp. */
  at: string;
  reason: FlowErrorReason;
  /** Masked and truncated; never the raw throw. */
  message: string;
}

/** Failures by reason, then by the local hour (`0`–`23`) they happened in. */
export type FlowFailHours = Partial<Record<FlowErrorReason, Record<string, number>>>;

export interface FlowStepMetrics {
  type: SkillType;
  ok: number;
  /** Failed but the flow carried on (`emitFailFlag`). */
  soft: number;
  /** Failed and ended the run. */
  hard: number;
  /** Only non-zero buckets are stored. */
  reasons: Partial<Record<FlowErrorReason, number>>;
  durationMsTotal: number;
  durationRuns: number;
  samples: FlowErrorSample[];
  /**
   * ISO timestamp of the latest success, so a step that failed last night and works again reads
   * differently from one still failing. Only on daily entries, like `hours`.
   */
  lastOkAt?: string;
  /** When the day's failures happened: flows failing in the same hour usually share one cause. */
  hours?: FlowFailHours;
}

/** How a flow's latest run ended, for the flow list. */
export interface FlowLastRun {
  /** ISO timestamp of when it ended. */
  at: string;
  outcome: MetricOutcome;
  /** It finished but lost a step to `emitFailFlag`. */
  degraded?: true;
  /**
   * Why it failed or lost a step, masked and cut: the run's own wording in the user's language at
   * the time (`displayError`, naming the step), so it is not translated again on the way out.
   */
  message?: string;
}

export interface FlowRunMetrics {
  /** Run-level outcome; a soft step failure still counts as a success here (see `degraded`). */
  runs: MetricCounts;
  /** Runs that finished but lost at least one step on the way. */
  degraded: number;
  steps: Record<string, FlowStepMetrics>;
  /** The day's latest run. Only on daily entries: its message expires with the retention window. */
  last?: FlowLastRun;
}

export interface FlowMetricsSnapshot {
  /** Lifetime totals, keyed by flow id. */
  flows: Record<string, FlowRunMetrics>;
  /** `YYYY-MM-DD` → flow id → counters. */
  daily: Record<string, Record<string, FlowRunMetrics>>;
  /** `YYYY-MM-DD` of the first recorded day; empty until something is recorded. */
  since: string;
}

/** Enough to see the pattern and the latest message without turning the store into a log. */
export const MAX_ERROR_SAMPLES = 3;
export const MAX_SAMPLE_CHARS = 200;
/** A ceiling on unbounded growth, not a product limit: nobody runs 200 distinct flows a month. */
export const MAX_TRACKED_FLOWS = 200;
export const FLOW_METRICS_RETENTION_DAYS = 30;

/**
 * Block markers only — they close a structure and cannot fail on their own, so counting their
 * successes would add a row per flow that always reads the same. `comment` is deliberately not
 * here: it interpolates a value the rest of the flow consumes, so it is a step like any other.
 */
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
  return { flows: {}, daily: {}, since: '' };
}

/** Each flow's latest run within the retention window: the newest day that has one. */
export function lastRunsOf(snapshot: FlowMetricsSnapshot): Record<string, FlowLastRun> {
  const result: Record<string, FlowLastRun> = {};
  for (const date of Object.keys(snapshot.daily).sort().reverse()) {
    for (const [flowId, flow] of Object.entries(snapshot.daily[date])) {
      if (flow.last && !(flowId in result)) result[flowId] = flow.last;
    }
  }
  return result;
}

/** The reason bucket with the most hits, used as the one-word diagnosis on a step row. */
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
