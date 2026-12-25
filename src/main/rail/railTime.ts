import type { RailNode, RailStop } from './railTypes';

export const DAY_MINUTES = 1_440;
const TAIPEI = 'Asia/Taipei';
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function clockMinutes(text: string): number {
  const match = /^(\d{1,2}):([0-5]\d)(?::\d{2})?$/u.exec(text.trim());
  if (!match) return Number.NaN;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function rollStops(raw: readonly { node: RailNode; arr: number; dep: number }[]): RailStop[] {
  let offset = 0;
  let last = -1;
  const stops: RailStop[] = [];
  for (const stop of raw) {
    const arrRaw = Number.isFinite(stop.arr) ? stop.arr : stop.dep;
    const depRaw = Number.isFinite(stop.dep) ? stop.dep : arrRaw;
    if (!Number.isFinite(arrRaw)) continue;
    if (arrRaw + offset < last) offset += DAY_MINUTES;
    const arr = arrRaw + offset;
    if (depRaw + offset < arr) offset += DAY_MINUTES;
    const dep = depRaw + offset;
    stops.push({ node: stop.node, arr, dep });
    last = dep;
  }
  return stops;
}

export interface TaipeiClock {
  date: string;
  minutes: number;
  weekday: (typeof WEEKDAYS)[number];
}

export function taipeiClock(now: Date): TaipeiClock {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: TAIPEI, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
    }).formatToParts(now).map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
    weekday: parts.weekday as TaipeiClock['weekday'],
  };
}

export function minutesToTaipeiMidnight(now: Date): number {
  const clock = taipeiClock(now);
  return DAY_MINUTES - clock.minutes;
}

export function formatClock(minutes: number): string {
  const day = Math.floor(minutes / DAY_MINUTES);
  const within = minutes - day * DAY_MINUTES;
  const text = `${String(Math.floor(within / 60)).padStart(2, '0')}:${String(within % 60).padStart(2, '0')}`;
  return day > 0 ? `${text} (+${day})` : text;
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`;
}

export function formatQueryTime(now: Date): string {
  const clock = taipeiClock(now);
  return `${clock.date} ${formatClock(clock.minutes)} (${clock.weekday}) ${TAIPEI}`;
}

export function isIsoDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(text)) return false;
  const parsed = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === text;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function dateArg(text: string | undefined, today: string): string {
  const word = text?.trim().toLowerCase() ?? '';
  if (!word || /^(today|now|今天|今日|現在)$/u.test(word)) return today;
  if (/^(tomorrow|明天|明日)$/u.test(word)) return addDays(today, 1);
  if (/^(後天|后天|day after tomorrow)$/u.test(word)) return addDays(today, 2);
  return text?.trim() ?? today;
}

export function timeArg(text: string | undefined): string | undefined {
  const word = text?.trim() ?? '';
  return !word || /^(now|current|現在|目前|此刻|即時)$/iu.test(word) ? undefined : word;
}

export function dayAndTime(date: string | undefined, time: string | undefined): { date?: string; time?: string } {
  const both = /^(\d{4}-\d{2}-\d{2})(?:\s+|T)(\d{1,2}:[0-5]\d)(?::\d{2})?$/u;
  const inTime = both.exec(time?.trim() ?? '');
  if (inTime && (!date?.trim() || date.trim() === inTime[1])) return { date: inTime[1], time: inTime[2] };
  const inDate = time?.trim() ? null : both.exec(date?.trim() ?? '');
  return inDate ? { date: inDate[1], time: inDate[2] } : { date, time };
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
