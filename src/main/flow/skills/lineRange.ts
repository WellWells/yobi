import { isLineRangePreset, LINE_RANGE_PRESETS } from '../../../shared/lineRange';
import { FlowUserError } from '../userError';

export interface ResolvedRange {
  sinceMs: number | null;
  untilMs: number | null;
}

export interface LineRangeConfig {
  range?: string;
  since?: string;
  until?: string;
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

function startOfDay(at: Date, dayOffset = 0): number {
  return new Date(at.getFullYear(), at.getMonth(), at.getDate() + dayOffset).getTime();
}

function endOfDay(at: Date, dayOffset = 0): number {
  return startOfDay(at, dayOffset + 1) - 1;
}

function parseDay(value: string, field: string): Date {
  const parts = DATE_ONLY.exec(value);
  if (!parts) {
    throw new FlowUserError(
      'flow.error.lineDateInvalid',
      { value },
      `the LINE date-range ${field} must look like 2026-09-01, got "${value}"`,
    );
  }
  const [year, month, day] = [Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])];
  const at = new Date(year, month, day);
  if (at.getFullYear() !== year || at.getMonth() !== month || at.getDate() !== day) {
    throw new FlowUserError(
      'flow.error.lineDateInvalid',
      { value },
      `the LINE date-range ${field} is not a real date: "${value}"`,
    );
  }
  return at;
}

function daysBefore(now: Date, days: number): number {
  const at = new Date(now);
  at.setDate(at.getDate() - days);
  return at.getTime();
}

export function resolveLineRange(config: LineRangeConfig, now: Date, lastRunMs: number | null = null): ResolvedRange {
  const preset = (config.range ?? '').trim() || 'all';
  if (!isLineRangePreset(preset)) {
    throw new Error(`unknown LINE date range "${preset}" — use one of: ${LINE_RANGE_PRESETS.join(', ')}`);
  }
  if (preset === 'all' || preset === 'unread') return { sinceMs: null, untilMs: null };
  if (preset === 'today') return { sinceMs: startOfDay(now), untilMs: null };
  if (preset === 'yesterday') return { sinceMs: startOfDay(now, -1), untilMs: endOfDay(now, -1) };
  if (preset === 'last7d') return { sinceMs: daysBefore(now, 7), untilMs: null };
  if (preset === 'last30d') return { sinceMs: daysBefore(now, 30), untilMs: null };
  if (preset === 'weekly') {
    return { sinceMs: Math.min(daysBefore(now, 7), Math.max(lastRunMs ?? Infinity, daysBefore(now, 30))), untilMs: null };
  }

  const since = (config.since ?? '').trim();
  const until = (config.until ?? '').trim();
  if (!since && !until) {
    throw new FlowUserError(
      'flow.error.lineRangeEmpty',
      {},
      'the LINE date range is set to "custom" but neither a start nor an end date was given',
    );
  }
  const sinceMs = since ? startOfDay(parseDay(since, 'start')) : null;
  const untilMs = until ? endOfDay(parseDay(until, 'end')) : null;
  if (sinceMs !== null && untilMs !== null && sinceMs > untilMs) {
    throw new FlowUserError(
      'flow.error.lineRangeReversed',
      { since, until },
      `the LINE date range ends before it starts (${since} → ${until})`,
    );
  }
  return { sinceMs, untilMs };
}
