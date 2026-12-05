import type { FlowDefinition, TriggerConfig } from './types';
import { daysInMonth, isOnceExpired, onceDueAt, resolveScheduleMode } from './flowScheduleCore';
import { normalizeCronTrigger } from './flowScheduleBuild';

const RUN_AT_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatLocalMoment(date: Date): string {
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())} (${WEEKDAYS[date.getDay()]})`;
}

export function oneTimeTriggerFromRunAt(
  runAt: string,
  now: Date = new Date(),
): { ok: true; trigger: TriggerConfig } | { ok: false; error: string } {
  const match = RUN_AT_RE.exec(runAt.trim());
  const usage = 'write "runAt" as "YYYY-MM-DD HH:mm" in the user\'s local time';
  if (!match) return { ok: false, error: `Invalid runAt "${runAt}" — ${usage}` };
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(month, year) || hour > 23 || minute > 59) {
    return { ok: false, error: `Invalid runAt "${runAt}" — no such date or time; ${usage}` };
  }
  const trigger = normalizeCronTrigger({
    type: 'cron',
    scheduleMode: 'once',
    onceDate: `${year}-${pad(month)}-${pad(day)}`,
    scheduleHour: hour,
    scheduleMinute: minute,
    catchUpMissed: true,
    deleteAfterRun: true,
  });
  if (isOnceExpired(trigger, now)) {
    return { ok: false, error: `runAt "${runAt}" is not in the future — it is now ${formatLocalMoment(now)}; pick a later moment` };
  }
  return { ok: true, trigger };
}

export function isOneTimeSchedule(trigger: TriggerConfig): boolean {
  return trigger.type === 'cron' && resolveScheduleMode(trigger) === 'once';
}

export function oneTimeRunAt(flow: Pick<FlowDefinition, 'trigger' | 'extraTriggers'>): Date | null {
  if ((flow.extraTriggers?.length ?? 0) > 0 || !isOneTimeSchedule(flow.trigger)) return null;
  return onceDueAt(flow.trigger);
}

export function localIsoMinute(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
