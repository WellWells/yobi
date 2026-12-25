import type {
  FlowErrorReason,
  FlowErrorSample,
  FlowLastRun,
  FlowMetricsSnapshot,
  FlowRunMetrics,
  FlowStepMetrics,
} from '../shared/flowMetrics';
import {
  MAX_ERROR_SAMPLES,
  MAX_SAMPLE_CHARS,
  MAX_TRACKED_FLOWS,
  classifyFlowError,
  zeroFlowRun,
  zeroFlowStep,
} from '../shared/flowMetrics';
import { compactPreview } from '../shared/textBudget';
import { maskSecrets } from './flow/agent/secretMask';
import { MAX_MANUAL_PER_DAY, manualClock } from '../shared/flowHabits';
import type { FlowManualEvent, FlowRunEvent, FlowStepEvent, FlowTokenEvent } from './flowMeter';

const DAILY_ENTRY = 0;

function flowEntries(data: FlowMetricsSnapshot, today: string, flowId: string): FlowRunMetrics[] {
  const day = data.daily[today] ?? {};
  data.daily[today] = day;
  const known = flowId in data.flows || flowId in day;
  if (!known && Object.keys(data.flows).length >= MAX_TRACKED_FLOWS) return [];
  const lifetime = data.flows[flowId] ?? zeroFlowRun();
  data.flows[flowId] = lifetime;
  const daily = day[flowId] ?? zeroFlowRun();
  day[flowId] = daily;
  return [daily, lifetime];
}

export function sampleMessage(raw: string): string {
  return compactPreview(maskSecrets(raw, true), MAX_SAMPLE_CHARS);
}

function pushSample(samples: FlowErrorSample[], sample: FlowErrorSample): void {
  samples.unshift(sample);
  if (samples.length > MAX_ERROR_SAMPLES) samples.length = MAX_ERROR_SAMPLES;
}

export function applyStepEvent(
  data: FlowMetricsSnapshot,
  today: string,
  event: FlowStepEvent,
  at: string,
): void {
  const reason = event.outcome === 'ok' ? null : classifyFlowError(event.type, event.error);
  const entries = flowEntries(data, today, event.flowId);

  for (const [index, flow] of entries.entries()) {
    const step = flow.steps[event.stepId] ?? zeroFlowStep(event.type);
    step.type = event.type;
    flow.steps[event.stepId] = step;
    step[event.outcome] += 1;
    step.durationMsTotal += Math.max(0, Math.trunc(event.durationMs));
    step.durationRuns += 1;
    if (!reason) {
      if (index === DAILY_ENTRY) step.lastOkAt = at;
      continue;
    }
    step.reasons[reason] = (step.reasons[reason] ?? 0) + 1;
    if (index === DAILY_ENTRY) {
      countHour(step, reason, at);
      pushSample(step.samples, { at, reason, message: sampleMessage(event.error ?? '') });
    }
  }
}

function countHour(step: FlowStepMetrics, reason: FlowErrorReason, at: string): void {
  const hour = new Date(at).getHours();
  if (Number.isNaN(hour)) return;
  const hours = step.hours ?? {};
  const byHour = hours[reason] ?? {};
  byHour[hour] = (byHour[hour] ?? 0) + 1;
  hours[reason] = byHour;
  step.hours = hours;
}

function lastRun(event: FlowRunEvent): FlowLastRun {
  const last: FlowLastRun = { at: event.at, outcome: event.outcome };
  const lost = event.outcome !== 'success' || event.degraded;
  if (event.outcome === 'success' && event.degraded) last.degraded = true;
  if (lost && event.message) last.message = sampleMessage(event.message);
  return last;
}

export function applyRunEvent(data: FlowMetricsSnapshot, today: string, event: FlowRunEvent): void {
  for (const [index, flow] of flowEntries(data, today, event.flowId).entries()) {
    flow.runs[event.outcome] += 1;
    if (event.degraded) flow.degraded += 1;
    if (index === DAILY_ENTRY) flow.last = lastRun(event);
  }
}

export function applyManualEvent(data: FlowMetricsSnapshot, today: string, event: FlowManualEvent): void {
  const [daily] = flowEntries(data, today, event.flowId);
  if (!daily) return;
  const manual = daily.manual ?? [];
  if (manual.length >= MAX_MANUAL_PER_DAY) return;
  daily.manual = [...manual, manualClock(event.at)];
}

export function applyTokenEvent(data: FlowMetricsSnapshot, today: string, event: FlowTokenEvent): void {
  for (const flow of flowEntries(data, today, event.flowId)) {
    const spent = flow.tokens ?? { input: 0, output: 0, runs: 0 };
    flow.tokens = { input: spent.input + event.input, output: spent.output + event.output, runs: spent.runs + 1 };
  }
}

export function pruneDailyBefore(daily: FlowMetricsSnapshot['daily'], cutoff: string): void {
  for (const date of Object.keys(daily)) {
    if (date < cutoff) delete daily[date];
  }
}

export function pruneDeadEntries(
  data: FlowMetricsSnapshot,
  activeFlowIds: Set<string>,
  activeStepIds: Set<string>,
): boolean {
  let changed = false;

  function sweep(flows: Record<string, FlowRunMetrics>): void {
    for (const [flowId, flow] of Object.entries(flows)) {
      if (!activeFlowIds.has(flowId)) {
        delete flows[flowId];
        changed = true;
        continue;
      }
      for (const stepId of Object.keys(flow.steps)) {
        if (activeStepIds.has(stepId)) continue;
        delete flow.steps[stepId];
        changed = true;
      }
    }
  }

  sweep(data.flows);
  for (const day of Object.values(data.daily)) sweep(day);
  const dismissed = data.habitDismissed?.filter((flowId) => activeFlowIds.has(flowId));
  if (dismissed && dismissed.length !== data.habitDismissed?.length) {
    data.habitDismissed = dismissed;
    changed = true;
  }
  return changed;
}
