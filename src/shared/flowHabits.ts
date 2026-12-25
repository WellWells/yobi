import type { FlowDefinition, TriggerConfig } from './types';
import type { FlowMetricsSnapshot } from './flowMetrics';
import { buildFlowCronExpression, normalizeCronTrigger } from './flowScheduleBuild';

export const MAX_MANUAL_PER_DAY = 12;
export const HABIT_LOOKBACK_DAYS = 14;
export const HABIT_MIN_DAYS = 4;
export const HABIT_RECENT_DAYS = 7;
export const HABIT_WINDOW_MINUTES = 60;
const ROUND_MINUTES = 5;
const WORKDAYS = [1, 2, 3, 4, 5];

export interface ScheduleHabit {
  hour: number;
  minute: number;
  weekdays: boolean;
  days: number;
}

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isManualClock(value: unknown): value is string {
  return typeof value === 'string' && CLOCK.test(value);
}

function minutesOf(clock: string): number {
  const [hour, minute] = clock.split(':').map(Number);
  return hour * 60 + minute;
}

function dayOffset(date: string, days: number): string {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
}

function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function manualClock(at: Date): string {
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
}

export function scheduleHabitOf(snapshot: FlowMetricsSnapshot, flowId: string, today: string): ScheduleHabit | null {
  if (snapshot.habitDismissed?.includes(flowId)) return null;
  const from = dayOffset(today, -(HABIT_LOOKBACK_DAYS - 1));
  const runs = Object.entries(snapshot.daily)
    .filter(([date]) => date >= from && date <= today)
    .map(([date, flows]) => ({ date, minutes: (flows[flowId]?.manual ?? []).filter(isManualClock).map(minutesOf).sort((a, b) => a - b) }))
    .filter((day) => day.minutes.length > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  const recent = dayOffset(today, -(HABIT_RECENT_DAYS - 1));
  let best: { date: string; minute: number }[] = [];
  for (const start of [...new Set(runs.flatMap((day) => day.minutes))].sort((a, b) => a - b)) {
    const hits = runs.flatMap((day) => {
      const first = day.minutes.find((minute) => minute >= start && minute < start + HABIT_WINDOW_MINUTES);
      return first === undefined ? [] : [{ date: day.date, minute: first }];
    });
    if (hits.length === 0 || hits[hits.length - 1].date < recent) continue;
    if (hits.length > best.length) best = hits;
  }
  if (best.length < HABIT_MIN_DAYS) return null;

  const sorted = best.map((hit) => hit.minute).sort((a, b) => a - b);
  const median = sorted[Math.floor((sorted.length - 1) / 2)];
  const at = median - (median % ROUND_MINUTES);
  const workdaysOnly = best.every((hit) => WORKDAYS.includes(weekdayOf(hit.date)));
  let weekendPassed = false;
  for (let date = best[0].date; date <= best[best.length - 1].date; date = dayOffset(date, 1)) {
    if (!WORKDAYS.includes(weekdayOf(date))) weekendPassed = true;
  }
  return { hour: Math.floor(at / 60), minute: at % 60, weekdays: workdaysOnly && weekendPassed, days: best.length };
}

export function habitTrigger(habit: ScheduleHabit): TriggerConfig {
  const trigger = normalizeCronTrigger({
    type: 'cron',
    scheduleMode: habit.weekdays ? 'weekly' : 'daily',
    scheduleHour: habit.hour,
    scheduleMinute: habit.minute,
    ...(habit.weekdays ? { weekdays: WORKDAYS } : {}),
  });
  return { ...trigger, cronExpression: buildFlowCronExpression(trigger) };
}

export function withHabitSchedule(
  flow: FlowDefinition,
  habit: ScheduleHabit,
): Pick<FlowDefinition, 'trigger' | 'extraTriggers'> {
  const schedule = habitTrigger(habit);
  if (flow.trigger.type === 'manual') return { trigger: schedule, extraTriggers: flow.extraTriggers ?? [] };
  return { trigger: flow.trigger, extraTriggers: [...(flow.extraTriggers ?? []), schedule] };
}

export function hasSchedule(flow: FlowDefinition): boolean {
  return [flow.trigger, ...(flow.extraTriggers ?? [])].some((trigger) => trigger.type === 'cron');
}
