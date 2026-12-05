import cron from 'node-cron';
import type { ScheduledTask } from 'node-cron';
import type { TriggerConfig } from '../../shared/types';
import {
  isOnceExpired,
  onceDueAt,
  resolveScheduleMode,
  shouldExecuteCronTriggerNow,
} from '../../shared/flowSchedule';

const MAX_TRIMMED_TICKS = 120;

const MINUTE_MS = 60_000;

export function nextAllowedRuns(
  source: Pick<ScheduledTask, 'getNextRuns'>,
  trigger: TriggerConfig,
  wanted: number,
): Date[] {
  if (resolveScheduleMode(trigger) === 'once') {
    const due = onceDueAt(trigger);
    return due && !isOnceExpired(trigger) ? [due] : [];
  }
  const cap = wanted * (MAX_TRIMMED_TICKS + 1);
  for (let count = wanted; ; count = Math.min(cap, count * 8)) {
    const runs = source.getNextRuns(count).filter((date) => shouldExecuteCronTriggerNow(trigger, date));
    if (runs.length >= wanted || count >= cap) return runs.slice(0, wanted);
  }
}

function patternSeconds(task: Pick<ScheduledTask, 'getPattern'>): number[] {
  try {
    const seconds = cron.parse(task.getPattern()).second;
    return seconds.length > 0 ? [...seconds].sort((a, b) => a - b) : [0];
  } catch {
    return [0];
  }
}

export function firstAllowedRunBetween(
  task: Pick<ScheduledTask, 'match' | 'getPattern'>,
  trigger: TriggerConfig,
  from: number,
  until: number,
): number | null {
  const seconds = patternSeconds(task);
  for (let minute = Math.floor(from / MINUTE_MS) * MINUTE_MS; minute <= until; minute += MINUTE_MS) {
    if (!task.match(new Date(minute + seconds[0]! * 1000))) continue;
    for (const second of seconds) {
      const time = minute + second * 1000;
      if (time < from) continue;
      if (time > until) return null;
      const date = new Date(time);
      if (shouldExecuteCronTriggerNow(trigger, date) && task.match(date)) return time;
    }
  }
  return null;
}

export function onceIsFirstCronMatch(trigger: TriggerConfig, now: Date = new Date()): boolean {
  const due = onceDueAt(trigger);
  if (!due) return false;
  for (let year = now.getFullYear(); year < due.getFullYear(); year += 1) {
    const candidate = new Date(year, due.getMonth(), due.getDate(), due.getHours(), due.getMinutes());
    if (candidate.getMonth() === due.getMonth() && candidate.getTime() > now.getTime()) return false;
  }
  return true;
}
