import Store from 'electron-store';
import dayjs from 'dayjs';
import { IPC } from '../shared/types';
import type { FlowMetricsSnapshot } from '../shared/flowMetrics';
import { FLOW_METRICS_RETENTION_DAYS, emptyFlowMetrics } from '../shared/flowMetrics';
import { normalizeFlowSnapshot } from './flowMetricsNormalize';
import { applyManualEvent, applyRunEvent, applyStepEvent, applyTokenEvent, pruneDailyBefore, pruneDeadEntries } from './flowMetricsApply';
import { scheduleHabitOf, type ScheduleHabit } from '../shared/flowHabits';
import { isBuiltinFlowId } from '../shared/builtinFlows';
import { config, getConfigDir } from './config';
import { sendToRenderer } from './helpers';
import { getLangCache } from './i18n';
import { localizeFlowSnapshot } from './flowMetricsDisplay';
import { setFlowMeterSinks } from './flowMeter';
import type { FlowManualEvent, FlowRunEvent, FlowStepEvent, FlowTokenEvent } from './flowMeter';

const store = new Store<FlowMetricsSnapshot>({
  name: 'flow-metrics',
  cwd: getConfigDir(),
  defaults: { ...emptyFlowMetrics() },
  clearInvalidConfig: true,
});

const FLUSH_DELAY_MS = 5_000;

let pending: FlowMetricsSnapshot | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

export function getFlowMetricsSnapshot(): FlowMetricsSnapshot {
  return pending ?? normalizeFlowSnapshot(store.store);
}

export function getFlowMetricsView(): FlowMetricsSnapshot {
  return localizeFlowSnapshot(getFlowMetricsSnapshot(), getLangCache());
}

function broadcast(data: FlowMetricsSnapshot): void {
  sendToRenderer(IPC.FLOW_METRICS_CHANGED, localizeFlowSnapshot(data, getLangCache()));
}

export function rebroadcastFlowMetrics(): void {
  broadcast(getFlowMetricsSnapshot());
}

export function flushFlowMetrics(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  const data = pending;
  pending = null;
  if (!data) return;
  try {
    store.store = data;
  } catch (err: unknown) {
    console.warn(`[flow-metrics] failed to persist: ${err instanceof Error ? err.message : String(err)}`);
  }
  broadcast(data);
}

function scheduleFlush(data: FlowMetricsSnapshot): void {
  pending = data;
  if (flushTimer) return;
  flushTimer = setTimeout(flushFlowMetrics, FLUSH_DELAY_MS);
  flushTimer.unref?.();
}

function mutate(apply: (data: FlowMetricsSnapshot, today: string) => void, label: string): void {
  if (!config.metricsEnabled) return;
  try {
    const data = getFlowMetricsSnapshot();
    const today = dayjs().format('YYYY-MM-DD');
    apply(data, today);
    if (!data.since) data.since = today;
    if (!data.tokensSince) data.tokensSince = today;
    pruneDailyBefore(data.daily, dayjs().subtract(FLOW_METRICS_RETENTION_DAYS, 'day').format('YYYY-MM-DD'));
    scheduleFlush(data);
  } catch (err: unknown) {
    console.warn(`[flow-metrics] failed to record ${label}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function onStep(event: FlowStepEvent): void {
  mutate((data, today) => applyStepEvent(data, today, event, new Date().toISOString()), `step/${event.outcome}`);
}

function onRun(event: FlowRunEvent): void {
  mutate((data, today) => applyRunEvent(data, today, event), `run/${event.outcome}`);
}

function onTokens(event: FlowTokenEvent): void {
  mutate((data, today) => applyTokenEvent(data, today, event), 'tokens');
}

function onManual(event: FlowManualEvent): void {
  if (isBuiltinFlowId(event.flowId)) return;
  mutate((data, today) => applyManualEvent(data, today, event), 'manual');
}

export function flowHabitFor(flowId: string): ScheduleHabit | null {
  if (!config.metricsEnabled || isBuiltinFlowId(flowId)) return null;
  return scheduleHabitOf(getFlowMetricsSnapshot(), flowId, dayjs().format('YYYY-MM-DD'));
}

export function dismissFlowHabit(flowId: string): void {
  if (typeof flowId !== 'string' || !flowId) return;
  try {
    const data = getFlowMetricsSnapshot();
    if (data.habitDismissed?.includes(flowId)) return;
    data.habitDismissed = [...(data.habitDismissed ?? []), flowId];
    scheduleFlush(data);
    flushFlowMetrics();
  } catch (err: unknown) {
    console.warn(`[flow-metrics] failed to dismiss a suggestion: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function pruneFlowMetrics(activeFlowIds: Set<string>, activeStepIds: Set<string>): void {
  try {
    const data = getFlowMetricsSnapshot();
    if (pruneDeadEntries(data, activeFlowIds, activeStepIds)) scheduleFlush(data);
  } catch (err: unknown) {
    console.warn(`[flow-metrics] failed to prune: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function resetFlowMetrics(): FlowMetricsSnapshot {
  const data = emptyFlowMetrics();
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  pending = null;
  try {
    store.store = data;
  } catch (err: unknown) {
    console.warn(`[flow-metrics] failed to reset: ${err instanceof Error ? err.message : String(err)}`);
    return getFlowMetricsSnapshot();
  }
  broadcast(data);
  return data;
}

setFlowMeterSinks({ onStep, onRun, onTokens, onManual });
