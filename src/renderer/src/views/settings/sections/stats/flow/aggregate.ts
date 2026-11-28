import type { FlowDefinition, MetricCounts, SkillType } from '../../../../../../../shared/types';
import type {
  FlowErrorReason,
  FlowErrorSample,
  FlowMetricsSnapshot,
  FlowRunMetrics,
} from '../../../../../../../shared/flowMetrics';
import { MAX_ERROR_SAMPLES, topReason } from '../../../../../../../shared/flowMetrics';
import { toIsoDate } from '../../../../../../../shared/localTime';
import { failureStatus, findIncidents, sporadicCutoff } from './incidents';
import type { FailureStatus, Incident, StepDay, StepDayHours } from './incidents';

export interface StepRow {
  flowId: string;
  flowName: string;
  stepId: string;
  label: string;
  type: SkillType;
  ok: number;
  soft: number;
  hard: number;
  failures: number;
  runs: number;
  reasons: Partial<Record<FlowErrorReason, number>>;
  reason: FlowErrorReason | null;
  avgMs: number;
  latest: FlowErrorSample | null;
  /** Days of the range the step ran on, newest first. */
  days: StepDay[];
  /** What it said, newest first, each message once. */
  messages: FlowErrorSample[];
  /** Whether it is still failing; null when the stored days cannot tell. */
  status: FailureStatus | null;
  /** When it last worked, empty when the stored days do not say. */
  lastOkAt: string;
  /** Failures no incident accounts for, and the reason most of them share. */
  ownFailures: number;
  ownReason: FlowErrorReason | null;
}

/** An incident as the page shows it: several flows failing together, as one row. */
export interface IncidentRow extends Incident {
  flows: { flowId: string; name: string; failures: number }[];
  /** Every flow in it works again, or at least one is still failing. */
  status: FailureStatus | null;
}

export interface FlowRow {
  flowId: string;
  name: string;
  runs: MetricCounts;
  runTotal: number;
  degraded: number;
  failures: number;
  steps: StepRow[];
}

export interface FlowStatsAggregate {
  flows: FlowRow[];
  /** Several flows failing together, newest first. */
  incidents: IncidentRow[];
  /** Every step that failed on its own, still failing first — the answer to "what is breaking". */
  issues: StepRow[];
  totalRuns: number;
  totalFailures: number;
  degradedRuns: number;
}

function zeroRun(): FlowRunMetrics {
  return { runs: { success: 0, failure: 0, timeout: 0 }, degraded: 0, steps: {} };
}

function mergeFlow(target: FlowRunMetrics, source: FlowRunMetrics): void {
  target.runs.success += source.runs.success;
  target.runs.failure += source.runs.failure;
  target.runs.timeout += source.runs.timeout;
  target.degraded += source.degraded;
  for (const [stepId, step] of Object.entries(source.steps)) {
    const current = target.steps[stepId] ?? {
      type: step.type,
      ok: 0,
      soft: 0,
      hard: 0,
      reasons: {},
      durationMsTotal: 0,
      durationRuns: 0,
      samples: [],
    };
    current.type = step.type;
    current.ok += step.ok;
    current.soft += step.soft;
    current.hard += step.hard;
    current.durationMsTotal += step.durationMsTotal;
    current.durationRuns += step.durationRuns;
    for (const [reason, count] of Object.entries(step.reasons) as [FlowErrorReason, number][]) {
      current.reasons[reason] = (current.reasons[reason] ?? 0) + count;
    }
    current.samples = [...current.samples, ...step.samples];
    if (step.lastOkAt && step.lastOkAt > (current.lastOkAt ?? '')) current.lastOkAt = step.lastOkAt;
    target.steps[stepId] = current;
  }
}

function stepKeyOf(flowId: string, stepId: string): string {
  return `${flowId}:${stepId}`;
}

/** Newest first, each message once: the same timeout 34 times over says one thing. */
function distinctMessages(samples: readonly FlowErrorSample[]): FlowErrorSample[] {
  const seen = new Set<string>();
  return samples.filter((sample) => {
    if (seen.has(sample.message)) return false;
    seen.add(sample.message);
    return true;
  });
}

const STATUS_RANK: Record<FailureStatus, number> = { ongoing: 0, sporadic: 1, recovered: 3 };
const UNKNOWN_RANK = 2;

function statusRank(status: FailureStatus | null): number {
  return status ? STATUS_RANK[status] : UNKNOWN_RANK;
}

/** Takes what the incidents account for out of each step's own figures. */
function separateIncidents(rows: Map<string, StepRow>, incidents: readonly Incident[]): void {
  const taken = new Map<string, Partial<Record<FlowErrorReason, number>>>();
  for (const incident of incidents) {
    for (const [key, count] of incident.bySteps) {
      const reasons = taken.get(key) ?? {};
      reasons[incident.reason] = (reasons[incident.reason] ?? 0) + count;
      taken.set(key, reasons);
    }
  }
  for (const [key, reasons] of taken) {
    const row = rows.get(key);
    if (!row) continue;
    const own: Partial<Record<FlowErrorReason, number>> = {};
    for (const [reason, count] of Object.entries(row.reasons) as [FlowErrorReason, number][]) {
      const left = count - (reasons[reason] ?? 0);
      if (left > 0) own[reason] = left;
    }
    row.ownFailures = Object.values(own).reduce((sum, count) => sum + count, 0);
    row.ownReason = topReason(own);
  }
}

/**
 * The step's own last failure inside the incident. Its later runs in the incident's last hour can
 * have worked already, so the end of that hour is only the fallback when the capped samples never
 * held one. Null when they did but later failures that day pushed it out: a full day of samples
 * with none inside says nothing about when inside the incident it last failed.
 */
function lastFailureIn(incident: Incident, samples: readonly FlowErrorSample[]): string | null {
  const from = incident.from.toISOString();
  const to = incident.to.toISOString();
  const inside = samples.find((sample) => sample.reason === incident.reason && sample.at >= from && sample.at < to);
  if (inside) return inside.at;
  const lastDay = toIsoDate(new Date(incident.to.getTime() - 1));
  const thatDay = samples.filter((sample) => toIsoDate(new Date(sample.at)) === lastDay).length;
  return thatDay >= MAX_ERROR_SAMPLES ? null : to;
}

/**
 * Whether a step worked again after its last failure in the incident. Its later failures of its
 * own are its own row's story, so they never hold an incident that is over open.
 */
function statusAfter(row: StepRow, incident: Incident, samples: readonly FlowErrorSample[]): FailureStatus | null {
  if (row.lastOkAt) {
    if (row.lastOkAt >= incident.to.toISOString()) return 'recovered';
    const lastFailure = lastFailureIn(incident, samples);
    if (lastFailure === null) return null;
    return row.lastOkAt > lastFailure ? 'recovered' : 'ongoing';
  }
  const lastDay = toIsoDate(new Date(incident.to.getTime() - 1));
  if (row.days.some((day) => day.date > lastDay && day.ok > 0)) return 'recovered';
  return row.days.some((day) => day.ok > 0) ? null : 'ongoing';
}

/** `samples` are each step's stored error samples, newest first. */
function incidentRow(
  incident: Incident,
  rows: Map<string, StepRow>,
  samples: Map<string, FlowErrorSample[]>,
): IncidentRow {
  const flows = new Map<string, IncidentRow['flows'][number]>();
  const statuses: (FailureStatus | null)[] = [];
  for (const [key, count] of incident.bySteps) {
    const row = rows.get(key);
    if (!row) continue;
    statuses.push(statusAfter(row, incident, samples.get(key) ?? []));
    const flow = flows.get(row.flowId) ?? { flowId: row.flowId, name: row.flowName, failures: 0 };
    flow.failures += count;
    flows.set(row.flowId, flow);
  }
  // Only a step that has not worked since its last failure in the incident keeps it open.
  const status = statuses.includes('ongoing') ? 'ongoing' : statuses.includes(null) ? null : 'recovered';
  return { ...incident, flows: [...flows.values()].sort((a, b) => b.failures - a.failures), status };
}

/**
 * Labels come from the live flow definitions, never from the store, so a renamed step reads
 * correctly and a deleted one simply stops being listed — the same contract the key stats have
 * with deleted BYOK keys.
 */
export function aggregateFlowStats(
  snapshot: FlowMetricsSnapshot | null,
  flows: FlowDefinition[],
  rangeDays: number,
  today: Date = new Date(),
): FlowStatsAggregate {
  const merged = new Map<string, FlowRunMetrics>();
  const stepDays = new Map<string, StepDay[]>();
  const dayHours: StepDayHours[] = [];
  const known = new Set(flows.flatMap((flow) => flow.steps.map((step) => stepKeyOf(flow.id, step.id))));
  for (let offset = rangeDays - 1; offset >= 0; offset--) {
    const day = new Date(today);
    day.setDate(day.getDate() - offset);
    const date = toIsoDate(day);
    const entry = snapshot?.daily[date];
    if (!entry) continue;
    for (const [flowId, counters] of Object.entries(entry)) {
      const target = merged.get(flowId) ?? zeroRun();
      mergeFlow(target, counters);
      merged.set(flowId, target);
      for (const [stepId, step] of Object.entries(counters.steps)) {
        const stepKey = stepKeyOf(flowId, stepId);
        if (!known.has(stepKey)) continue;
        const days = stepDays.get(stepKey) ?? [];
        days.unshift({ date, ok: step.ok, failures: step.soft + step.hard });
        stepDays.set(stepKey, days);
        dayHours.push({ flowId, stepKey, day, hours: step.hours });
      }
    }
  }

  const result: FlowStatsAggregate = {
    flows: [],
    incidents: [],
    issues: [],
    totalRuns: 0,
    totalFailures: 0,
    degradedRuns: 0,
  };

  const rows = new Map<string, StepRow>();
  const samplesByStep = new Map<string, FlowErrorSample[]>();
  const sporadicSince = toIsoDate(sporadicCutoff(today));
  for (const flow of flows) {
    const counters = merged.get(flow.id);
    if (!counters) continue;
    const runTotal = counters.runs.success + counters.runs.failure + counters.runs.timeout;
    const steps: StepRow[] = [];
    for (const step of flow.steps) {
      const stats = counters.steps[step.id];
      if (!stats) continue;
      const failures = stats.soft + stats.hard;
      const samples = [...stats.samples].sort((a, b) => b.at.localeCompare(a.at));
      const stepKey = stepKeyOf(flow.id, step.id);
      const days = stepDays.get(stepKey) ?? [];
      const row: StepRow = {
        flowId: flow.id,
        flowName: flow.name,
        stepId: step.id,
        label: step.label,
        type: stats.type,
        ok: stats.ok,
        soft: stats.soft,
        hard: stats.hard,
        failures,
        runs: stats.ok + failures,
        reasons: stats.reasons,
        reason: topReason(stats.reasons),
        avgMs: stats.durationRuns > 0 ? Math.round(stats.durationMsTotal / stats.durationRuns) : 0,
        latest: samples[0] ?? null,
        days,
        messages: distinctMessages(samples),
        status: failureStatus(days, samples[0]?.at ?? '', stats.lastOkAt ?? '', sporadicSince),
        lastOkAt: stats.lastOkAt ?? '',
        ownFailures: failures,
        ownReason: topReason(stats.reasons),
      };
      rows.set(stepKey, row);
      samplesByStep.set(stepKey, samples);
      steps.push(row);
    }
    steps.sort((a, b) => b.failures - a.failures || b.runs - a.runs);
    const failures = steps.reduce((sum, step) => sum + step.failures, 0);

    result.flows.push({
      flowId: flow.id,
      name: flow.name,
      runs: counters.runs,
      runTotal,
      degraded: counters.degraded,
      failures,
      steps,
    });
    result.totalRuns += runTotal;
    result.totalFailures += failures;
    result.degradedRuns += counters.degraded;
  }

  const incidents = findIncidents(dayHours);
  separateIncidents(rows, incidents);
  result.incidents = incidents.map((incident) => incidentRow(incident, rows, samplesByStep));
  result.issues = [...rows.values()].filter((row) => row.ownFailures > 0);

  result.flows.sort((a, b) => b.failures - a.failures || b.runTotal - a.runTotal);
  result.issues.sort((a, b) => statusRank(a.status) - statusRank(b.status)
    || b.ownFailures - a.ownFailures || b.runs - a.runs);
  return result;
}

export function flowSuccessRate(row: FlowRow): number {
  return row.runTotal > 0 ? row.runs.success / row.runTotal : 0;
}

/** Seconds once past a second: a step that averages 47 s is the story, not 47,231 ms. */
export function formatDuration(ms: number): string {
  if (ms <= 0) return '—';
  if (ms < 1_000) return `${ms} ms`;
  const seconds = ms / 1_000;
  return seconds < 10 ? `${seconds.toFixed(1)} s` : `${Math.round(seconds)} s`;
}
