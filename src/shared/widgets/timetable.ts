import { addDays, daysBetween, parseDay } from '../dateSpan';
import { isReadTime } from './readTime';

export const TIMETABLE_OPERATORS = ['thsr', 'tra', 'trtc', 'tymc', 'krtc', 'klrt', 'danhai', 'ankeng'] as const;
export type TimetableOperator = (typeof TIMETABLE_OPERATORS)[number];

export interface TimetableQuery {
  k: 'timetable';
  from: string[];
  to: string[];
  d: string;
  m: 'any' | 'thsr' | 'tra' | 'metro';
}

export interface TimetableFare {
  a: number;
  h?: number;
  b?: number;
  u?: number;
}

interface TimetableCalls {
  i?: number[];
  z?: number;
}

export interface TimetableLeg extends TimetableCalls { o: TimetableOperator; n: string; y: string; d: number; a: number; f: number; t: number }

export interface TimetableRow extends TimetableCalls {
  o: TimetableOperator;
  n: string;
  y: string;
  d: number;
  a: number | null;
  f: number;
  t: number;
  p?: number;
  c?: string[];
  h?: string;
  l?: number;
  la?: number;
  x?: TimetableLeg[];
}

export interface TimetableGap {
  o: TimetableOperator;
  g: 'failed' | 'old' | 'partial' | 'far' | 'fares' | 'oldFares' | 'guess';
  at?: number;
}

export interface TimetableWidget {
  k: 'timetable';
  v: 1;
  q: TimetableQuery;
  n: [string, string];
  r: number;
  at?: number;
  by?: 1;
  s: string[];
  e: TimetableFare[];
  w: TimetableRow[];
  g?: TimetableGap[];
}

export const TIMETABLE_MAX_ROWS = 600;
export const TIMETABLE_PAGE = 5;
const MAX_STOPS = 150;
const MAX_STATIONS = 300;
const MAX_MINUTE = 2 * 1_440;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const minute = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < MAX_MINUTE;
const short = (v: unknown, max = 60): v is string => typeof v === 'string' && v.length <= max;
const operator = (v: unknown): v is TimetableOperator => (TIMETABLE_OPERATORS as readonly unknown[]).includes(v);
const price = (v: unknown): v is number => finite(v) && v > 0 && v < 100_000;
const isoDay = (v: unknown): v is string => typeof v === 'string' && parseDay(v, '2000-01-01') === v;
const STATION = /^[a-z]{3,6}:[A-Za-z0-9]{1,8}$/;

function readStations(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 6) return null;
  return raw.every((one) => typeof one === 'string' && STATION.test(one) && operator(one.split(':')[0])) ? [...raw as string[]] : null;
}

export function readTimetableQuery(raw: unknown): TimetableQuery | null {
  if (!raw || typeof raw !== 'object') return null;
  const { k, from, to, d, m } = raw as Record<string, unknown>;
  const starts = readStations(from);
  const ends = readStations(to);
  if (k !== 'timetable' || !starts || !ends || !isoDay(d) || !['any', 'thsr', 'tra', 'metro'].includes(m as string)) return null;
  const rail = (key: string): boolean => /^(?:thsr|tra):/.test(key);
  if (![...starts, ...ends].every((key) => rail(key) !== (m === 'metro'))) return null;
  return { k, from: starts, to: ends, d, m: m as TimetableQuery['m'] };
}

function readFare(raw: unknown): TimetableFare | null {
  if (!raw || typeof raw !== 'object') return null;
  const { a, h, b, u } = raw as Record<string, unknown>;
  if (!price(a) || ![h, b, u].every((one) => one === undefined || price(one))) return null;
  return { a, ...(h !== undefined ? { h: h as number } : {}), ...(b !== undefined ? { b: b as number } : {}), ...(u !== undefined ? { u: u as number } : {}) };
}

export interface TimetableStop { station: number; arrives: number; stands: number }

export function stopsOnTheWay({ i, d }: Pick<TimetableLeg, 'i' | 'd'>): TimetableStop[] | null {
  if (!i) return null;
  let at = d;
  return Array.from({ length: i.length / 3 }, (_, n): TimetableStop => {
    const [station, ride, stands] = i.slice(n * 3, n * 3 + 3);
    const arrives = at + ride;
    at = arrives + stands;
    return { station, arrives, stands };
  });
}

function readCalls(raw: unknown, until: number, stations: number): TimetableCalls | null {
  const { i, z, d } = raw as { i?: unknown; z?: unknown; d: number };
  if (z !== undefined && !(Number.isInteger(z) && (z as number) >= 0 && (z as number) < stations)) return null;
  const end = z !== undefined ? { z: z as number } : {};
  if (i === undefined) return end;
  if (!Array.isArray(i) || i.length % 3 !== 0 || i.length > MAX_STOPS * 3 || !i.every((one) => Number.isInteger(one) && one >= 0)) return null;
  const stops = stopsOnTheWay({ i, d }) ?? [];
  const last = stops.at(-1);
  if (stops.some(({ station }) => station >= stations) || (last && last.arrives + last.stands > until)) return null;
  return { i: [...i as number[]], ...end };
}

function readLeg(raw: unknown, stations: number): TimetableLeg | null {
  if (!raw || typeof raw !== 'object') return null;
  const { o, n, y, d, a, f, t } = raw as Record<string, unknown>;
  const at = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < stations;
  if (!operator(o) || !short(n, 12) || !short(y, 30) || !minute(d) || !minute(a) || a < d || !at(f) || !at(t)) return null;
  const calls = readCalls(raw, a, stations);
  return calls && { o, n, y, d, a, f, t, ...calls };
}

function readRow(raw: unknown, stations: number, fares: number): TimetableRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const { a, p, c, h, l, la, x } = raw as Record<string, unknown>;
  const base = readLeg({ ...raw, a: a === null ? (raw as { d: unknown }).d : a }, stations);
  if (!base) return null;
  if (p !== undefined && !(Number.isInteger(p) && (p as number) >= 0 && (p as number) < fares)) return null;
  if (c !== undefined && !(Array.isArray(c) && c.length <= 6 && c.every((one) => short(one)))) return null;
  if (h !== undefined && !short(h, 200)) return null;
  if (l !== undefined && !(Number.isInteger(l) && (l as number) >= 0 && (l as number) < 1_440)) return null;
  if (la !== undefined && !isReadTime(la)) return null;
  const legs = x === undefined ? undefined : Array.isArray(x) && x.length === 2 ? x.map((one) => readLeg(one, stations)) : [null];
  if (legs?.includes(null)) return null;
  return {
    ...base, a: a === null ? null : base.a,
    ...(p !== undefined ? { p: p as number } : {}), ...(c !== undefined ? { c: c as string[] } : {}), ...(h !== undefined ? { h: h as string } : {}),
    ...(l !== undefined ? { l: l as number } : {}), ...(la !== undefined ? { la } : {}), ...(legs ? { x: legs as TimetableLeg[] } : {}),
  };
}

function readGap(raw: unknown): TimetableGap | null {
  if (!raw || typeof raw !== 'object') return null;
  const { o, g, at } = raw as Record<string, unknown>;
  if (!operator(o) || !['failed', 'old', 'partial', 'far', 'fares', 'oldFares', 'guess'].includes(g as string) || (at !== undefined && !isReadTime(at))) return null;
  return { o, g: g as TimetableGap['g'], ...(at !== undefined ? { at } : {}) };
}

function readAll<T>(raw: unknown, max: number, read: (one: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw) || raw.length > max) return null;
  const items = raw.map(read);
  return items.includes(null) ? null : items as T[];
}

export function readTimetable(raw: unknown): TimetableWidget | null {
  if (!raw || typeof raw !== 'object') return null;
  const { k, v, q, n, r, at, by, s, e, w, g } = raw as Record<string, unknown>;
  const query = readTimetableQuery(q);
  if (k !== 'timetable' || v !== 1 || !query || !isReadTime(r) || (at !== undefined && !minute(at))) return null;
  if (!Array.isArray(n) || n.length !== 2 || !n.every((one) => short(one))) return null;
  const stations = readAll(s, MAX_STATIONS, (one) => (short(one, 40) && one ? one : null));
  const fares = readAll(e, 200, readFare);
  if (!stations || !fares) return null;
  const rows = readAll(w, TIMETABLE_MAX_ROWS, (one) => readRow(one, stations.length, fares.length));
  const gaps = g === undefined ? [] : readAll(g, 20, readGap);
  if (!rows || rows.length === 0 || !gaps || rows.some((row, i) => i > 0 && row.d < rows[i - 1].d)) return null;
  return {
    k, v, q: query, n: [n[0] as string, n[1] as string], r, ...(at !== undefined ? { at: at as number } : {}), ...(by === 1 ? { by: 1 as const } : {}),
    s: stations, e: fares, w: rows, ...(gaps.length > 0 ? { g: gaps } : {}),
  };
}

export function clockText(minutes: number): string {
  const within = minutes % 1_440;
  return `${String(Math.floor(within / 60)).padStart(2, '0')}:${String(within % 60).padStart(2, '0')}`;
}

export function taipeiNow(now: number): { day: string; minutes: number } {
  const at = new Date(now + 8 * 3_600_000);
  return { day: at.toISOString().slice(0, 10), minutes: at.getUTCHours() * 60 + at.getUTCMinutes() };
}

export function minuteOf(day: string, now: number): number {
  const clock = taipeiNow(now);
  return daysBetween(day, clock.day) * 1_440 + clock.minutes;
}

export function hasLeft(row: TimetableRow, at: number): boolean {
  return row.d + (row.l ?? 0) < at;
}

export function openingRow(widget: TimetableWidget, rows: readonly TimetableRow[] = widget.w): number {
  if (widget.at === undefined || rows.length === 0) return 0;
  const { at } = widget;
  if (widget.by) {
    const last = rows.reduce((found, row, i) => ((row.a ?? row.d) <= at ? i : found), -1);
    return Math.max(0, last - TIMETABLE_PAGE + 1);
  }
  const first = rows.findIndex((row) => !hasLeft(row, at));
  return first < 0 ? Math.max(0, rows.length - TIMETABLE_PAGE) : Math.min(first, Math.max(0, rows.length - TIMETABLE_PAGE));
}

export interface TimetableView { from: number; only?: TimetableOperator; via?: string }
export type TimetableFilter = Pick<TimetableView, 'only' | 'via'>;

export const defaultTimetableView = (widget: TimetableWidget): TimetableView => ({ from: openingRow(widget) });

const trainsOf = (row: TimetableRow): (TimetableCalls & Pick<TimetableLeg, 'o' | 'd' | 'f' | 't'>)[] => row.x ?? [row];

export interface ViaStation { o: TimetableOperator; name: string }
export const viaKey = ({ o, name }: ViaStation): string => `${o}:${name}`;

function viaOf(widget: TimetableWidget, key: string): { o: string; station: number } {
  const [o, name = ''] = key.split(/:(.*)/s);
  return { o, station: widget.s.indexOf(name) };
}

function passed(row: TimetableRow, o: string): number[] {
  const trains = trainsOf(row);
  return [...new Set(trains.flatMap((train, n) => (train.o !== o ? [] : [
    ...(n > 0 ? [train.f] : []), ...(stopsOnTheWay(train) ?? []).map(({ station }) => station), ...(n < trains.length - 1 ? [train.t] : []),
  ])))];
}

export function timeAtVia(row: TimetableRow, widget: TimetableWidget, via: string): { name: string; at: number; until?: number } | null {
  const { o, station } = viaOf(widget, via);
  const name = widget.s[station];
  if (name === undefined) return null;
  if (row.x) {
    const [first, second] = row.x;
    const [off, on] = [first.o === o && first.t === station, second.o === o && second.f === station];
    if (off && on) return { name, at: first.a, until: second.d };
    if (off || on) return { name, at: off ? first.a : second.d };
  }
  const stop = trainsOf(row).filter((train) => train.o === o).flatMap((train) => stopsOnTheWay(train) ?? []).find((one) => one.station === station);
  return stop ? { name, at: stop.arrives } : null;
}

export function timetableRows(widget: TimetableWidget, { only, via }: TimetableFilter): TimetableRow[] {
  if (only === undefined && via === undefined) return widget.w;
  const at = via === undefined ? null : viaOf(widget, via);
  return widget.w.filter((row) => (only === undefined || trainsOf(row).some((train) => train.o === only)) && (!at || passed(row, at.o).includes(at.station)));
}

export function viaStations(widget: TimetableWidget, only?: TimetableOperator): ViaStation[] {
  const rows = timetableRows(widget, { only });
  return operatorsIn(widget).filter((o) => only === undefined || o === only).flatMap((o) => {
    const rides = rows.map((row) => passed(row, o));
    const line: number[] = [];
    for (const ride of [...rides].sort((a, b) => b.length - a.length)) {
      let at = 0;
      for (const station of ride) {
        const held = line.indexOf(station);
        if (held >= 0) at = Math.max(at, held + 1);
        else line.splice(at++, 0, station);
      }
    }
    return line.filter((station) => rides.filter((ride) => ride.includes(station)).length < rows.length).map((station): ViaStation => ({ o, name: widget.s[station] }));
  });
}

export function fittingFilter(widget: TimetableWidget, { only, via }: { only?: unknown; via?: unknown }): TimetableFilter {
  const kept = operator(only) && operatorsIn(widget).includes(only) ? { only } : {};
  return typeof via === 'string' && viaStations(widget, kept.only).some((one) => viaKey(one) === via) ? { ...kept, via } : kept;
}

export function readTimetableView(raw: unknown, widget: TimetableWidget): TimetableView {
  const { from, only, via } = (raw ?? {}) as Record<string, unknown>;
  const shown = fittingFilter(widget, { only, via });
  const count = timetableRows(widget, shown).length;
  return Number.isInteger(from) && (from as number) >= 0 && (from as number) < count ? { from: from as number, ...shown } : defaultTimetableView(widget);
}

export const DELAY_FRESH_MS = 10 * 60_000;
const ASKED_NOW_MIN = 5;

export const delayReadAt = (widget: TimetableWidget, row: TimetableRow): number => row.la ?? widget.r;

export function delayNow(widget: TimetableWidget, row: TimetableRow, now: number): number | undefined {
  return now - delayReadAt(widget, row) <= DELAY_FRESH_MS ? row.l : undefined;
}

export function changesLeftOut({ q, w }: TimetableWidget): boolean {
  return q.m !== 'metro' && w.some((row) => !row.x);
}

export function hasPassed(widget: TimetableWidget, row: TimetableRow, now: number): boolean {
  return hasLeft({ ...row, l: delayNow(widget, row, now) }, minuteOf(widget.q.d, now));
}

export function pageFrom(from: number, count: number): number {
  return Math.max(0, Math.min(from, count - TIMETABLE_PAGE));
}

export function viewOfDay(read: TimetableWidget, answered: TimetableWidget, view: TimetableView, now: number): TimetableView {
  const kept = fittingFilter(read, view);
  const named = answered.at !== undefined && Math.abs(answered.at - minuteOf(answered.q.d, answered.r)) > ASKED_NOW_MIN;
  const clock = minuteOf(read.q.d, now);
  const { at, by } = named && answered.at! >= clock ? answered : { at: clock >= 0 ? clock : undefined, by: undefined };
  return { from: openingRow({ ...read, at, by }, timetableRows(read, kept)), ...kept };
}

export function operatorsIn(widget: TimetableWidget): TimetableOperator[] {
  return TIMETABLE_OPERATORS.filter((one) => widget.w.some((row) => row.o === one || row.x?.some((leg) => leg.o === one)));
}

export const TIMETABLE_DAYS_AHEAD: Readonly<Record<TimetableQuery['m'], number>> = { any: 60, thsr: 28, tra: 60, metro: 60 };

export function otherDay(query: TimetableQuery, days: number, today: string): TimetableQuery | null {
  const d = addDays(query.d, days);
  const ahead = daysBetween(today, d);
  return ahead < 0 || ahead > TIMETABLE_DAYS_AHEAD[query.m] ? null : { ...query, d };
}
