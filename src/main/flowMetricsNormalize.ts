import type { MetricCounts, MetricOutcome, SkillType } from '../shared/types';
import type {
  FlowErrorReason,
  FlowErrorSample,
  FlowFailHours,
  FlowLastRun,
  FlowMetricsSnapshot,
  FlowRunMetrics,
  FlowStepMetrics,
} from '../shared/flowMetrics';
import { FLOW_ERROR_REASONS, MAX_ERROR_SAMPLES, MAX_SAMPLE_CHARS, zeroFlowRun } from '../shared/flowMetrics';
import { toCount } from './metricsNormalize';

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const REASON_SET = new Set<string>(FLOW_ERROR_REASONS);

function asObject(raw: unknown): Record<string, unknown> {
  return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? (raw as Record<string, unknown>) : {};
}

function normalizeCounts(raw: unknown): MetricCounts {
  const obj = asObject(raw);
  return { success: toCount(obj.success), failure: toCount(obj.failure), timeout: toCount(obj.timeout) };
}

function normalizeReasons(raw: unknown): Partial<Record<FlowErrorReason, number>> {
  const reasons: Partial<Record<FlowErrorReason, number>> = {};
  for (const [key, value] of Object.entries(asObject(raw))) {
    if (!REASON_SET.has(key)) continue;
    const count = toCount(value);
    if (count > 0) reasons[key as FlowErrorReason] = count;
  }
  return reasons;
}

function normalizeSamples(raw: unknown): FlowErrorSample[] {
  if (!Array.isArray(raw)) return [];
  const samples: FlowErrorSample[] = [];
  for (const entry of raw) {
    const obj = asObject(entry);
    const message = typeof obj.message === 'string' ? obj.message : '';
    const reason = typeof obj.reason === 'string' && REASON_SET.has(obj.reason) ? obj.reason as FlowErrorReason : 'other';
    const at = typeof obj.at === 'string' ? obj.at : '';
    if (!message && !at) continue;
    samples.push({ at, reason, message });
    if (samples.length >= MAX_ERROR_SAMPLES) break;
  }
  return samples;
}

const HOUR_KEY = /^(?:1?\d|2[0-3])$/;

function normalizeHours(raw: unknown): FlowFailHours | undefined {
  const hours: FlowFailHours = {};
  for (const [reason, entry] of Object.entries(asObject(raw))) {
    if (!REASON_SET.has(reason)) continue;
    const byHour: Record<string, number> = {};
    for (const [hour, value] of Object.entries(asObject(entry))) {
      const count = toCount(value);
      if (HOUR_KEY.test(hour) && count > 0) byHour[hour] = count;
    }
    if (Object.keys(byHour).length > 0) hours[reason as FlowErrorReason] = byHour;
  }
  return Object.keys(hours).length > 0 ? hours : undefined;
}

function normalizeStep(raw: unknown): FlowStepMetrics | null {
  const obj = asObject(raw);
  const type = typeof obj.type === 'string' ? obj.type as SkillType : null;
  if (!type) return null;
  const hours = normalizeHours(obj.hours);
  return {
    type,
    ok: toCount(obj.ok),
    soft: toCount(obj.soft),
    hard: toCount(obj.hard),
    reasons: normalizeReasons(obj.reasons),
    durationMsTotal: toCount(obj.durationMsTotal),
    durationRuns: toCount(obj.durationRuns),
    samples: normalizeSamples(obj.samples),
    ...(typeof obj.lastOkAt === 'string' && obj.lastOkAt ? { lastOkAt: obj.lastOkAt } : {}),
    ...(hours ? { hours } : {}),
  };
}

const OUTCOMES = new Set<string>(['success', 'failure', 'timeout']);

function normalizeLastRun(raw: unknown): FlowLastRun | undefined {
  const obj = asObject(raw);
  if (typeof obj.at !== 'string' || !obj.at || typeof obj.outcome !== 'string' || !OUTCOMES.has(obj.outcome)) return undefined;
  const last: FlowLastRun = { at: obj.at, outcome: obj.outcome as MetricOutcome };
  if (obj.degraded === true) last.degraded = true;
  if (typeof obj.message === 'string' && obj.message) last.message = obj.message.slice(0, MAX_SAMPLE_CHARS);
  return last;
}

function normalizeFlow(raw: unknown): FlowRunMetrics {
  const obj = asObject(raw);
  const flow = zeroFlowRun();
  flow.runs = normalizeCounts(obj.runs);
  flow.degraded = toCount(obj.degraded);
  const last = normalizeLastRun(obj.last);
  if (last) flow.last = last;
  for (const [stepId, entry] of Object.entries(asObject(obj.steps))) {
    if (!stepId) continue;
    const step = normalizeStep(entry);
    if (step) flow.steps[stepId] = step;
  }
  return flow;
}

function normalizeFlowMap(raw: unknown): Record<string, FlowRunMetrics> {
  const flows: Record<string, FlowRunMetrics> = {};
  for (const [flowId, entry] of Object.entries(asObject(raw))) {
    if (flowId) flows[flowId] = normalizeFlow(entry);
  }
  return flows;
}

function normalizeSince(raw: unknown, daily: Record<string, unknown>): string {
  if (typeof raw === 'string' && DATE_KEY.test(raw)) return raw;
  return Object.keys(daily).sort()[0] ?? '';
}

/**
 * The store is user-writable JSON on disk, so every read is treated as untrusted: an unknown
 * reason key, a step with no type, or a hand-edited number all normalize away rather than
 * reaching the renderer.
 */
export function normalizeFlowSnapshot(raw: unknown): FlowMetricsSnapshot {
  const obj = asObject(raw);
  const daily: Record<string, Record<string, FlowRunMetrics>> = {};
  for (const [date, entry] of Object.entries(asObject(obj.daily))) {
    if (!DATE_KEY.test(date)) continue;
    daily[date] = normalizeFlowMap(entry);
  }
  return {
    flows: normalizeFlowMap(obj.flows),
    daily,
    since: normalizeSince(obj.since, daily),
  };
}
