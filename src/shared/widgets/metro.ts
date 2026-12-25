import { parseDay } from '../dateSpan';
import { isReadTime } from './readTime';
import { DELAY_FRESH_MS, minuteOf } from './timetable';

export const METRO_LINES = [
  'trtc:BR', 'trtc:R', 'trtc:G', 'trtc:O', 'trtc:BL', 'trtc:Y', 'tymc:A', 'danhai:V', 'ankeng:K', 'sanying:LB', 'tmrt:G', 'krtc:R', 'krtc:O', 'klrt:C',
] as const;
export type MetroLine = (typeof METRO_LINES)[number];
export const METRO_NETWORKS = ['trtc', 'tymc', 'danhai', 'ankeng', 'sanying', 'tmrt', 'krtc', 'klrt'] as const;
export type MetroNetworkId = (typeof METRO_NETWORKS)[number];
export const networkOf = (line: MetroLine): MetroNetworkId => line.split(':')[0] as MetroNetworkId;

export interface MetroQuery {
  k: 'metro';
  s: string[];
}

export interface MetroHeadway {
  p?: number;
  o: number;
  l?: number;
  t?: string[];
}

export const METRO_GAPS = ['failed', 'part', 'far', 'guess', 'today'] as const;
export type MetroGap = (typeof METRO_GAPS)[number];

export interface MetroWay {
  l: MetroLine;
  c: string;
  i: number;
  to: string[];
  ring?: string;
  w?: number[];
  y?: number[];
  ks?: string[];
  f?: number;
  e?: number;
  x?: { d: number; to?: string; v?: 1 };
  h?: MetroHeadway;
  g?: MetroGap[];
}

export interface MetroWidget {
  k: 'metro';
  v: 1;
  q: MetroQuery;
  n: string[];
  d: string;
  r: number;
  at?: number;
  w: MetroWay[];
}

export const METRO_PAGE = 12;
export const METRO_DAY_END = 1_440 + 240;
const MAX_STATIONS = 4;
const MAX_WAYS = 12;
const MAX_TRAINS = 600;
const COMING = 3;

const short = (v: unknown, max = 40): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const minute = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 2 * 1_440;
const interval = (v: unknown): v is number => typeof v === 'number' && v > 0 && v <= 240;
const listOf = <T>(v: unknown, max: number, ok: (one: unknown) => one is T): v is T[] => Array.isArray(v) && v.length > 0 && v.length <= max && v.every(ok);
const optional = <T>(v: unknown, ok: (one: unknown) => one is T): v is T | undefined => v === undefined || ok(v);
const stationKey = (v: unknown): v is string => typeof v === 'string' && /^[a-z]{4,7}:[A-Za-z0-9]{1,6}$/.test(v) && (METRO_NETWORKS as readonly string[]).includes(v.split(':')[0]);

export function readMetroQuery(raw: unknown): MetroQuery | null {
  const { k, s } = (raw ?? {}) as Record<string, unknown>;
  return k === 'metro' && listOf(s, MAX_STATIONS, stationKey) ? { k, s: [...s] } : null;
}

function readHeadway(raw: unknown): MetroHeadway | null {
  const { p, o, l, t } = (raw ?? {}) as Record<string, unknown>;
  if (!interval(o) || !optional(p, interval) || !optional(l, interval) || !(t === undefined || listOf(t, 6, (one): one is string => short(one, 20)))) return null;
  return { ...(p !== undefined ? { p } : {}), o, ...(l !== undefined ? { l } : {}), ...(t ? { t: [...t] } : {}) };
}

function readNext(raw: unknown): MetroWay['x'] | null {
  const { d, to, v } = (raw ?? {}) as Record<string, unknown>;
  return minute(d) && optional(to, (one): one is string => short(one)) ? { d, ...(to !== undefined ? { to } : {}), ...(v === 1 ? { v: 1 as const } : {}) } : null;
}

function readWay(raw: unknown, stations: readonly string[]): MetroWay | null {
  const { l, c, i, to, ring, w, y, ks, f, e, x, h, g } = (raw ?? {}) as Record<string, unknown>;
  if (!(METRO_LINES as readonly unknown[]).includes(l) || !short(c, 6) || !Number.isInteger(i) || !stations[i as number]?.startsWith(`${networkOf(l as MetroLine)}:`)) return null;
  if (!listOf(to, 4, (one): one is string => short(one)) || !optional(ring, (one): one is string => short(one, 10)) || !optional(f, minute) || !optional(e, minute)) return null;
  if (w !== undefined && !(listOf(w, MAX_TRAINS, minute) && w.every((one, n) => n === 0 || one >= w[n - 1]))) return null;
  const named = w !== undefined && listOf(ks, 6, (one): one is string => short(one, 20))
    && Array.isArray(y) && y.length === w.length && y.every((one) => Number.isInteger(one) && one >= 0 && one < ks.length);
  if (!named && (y !== undefined || ks !== undefined)) return null;
  const next = x === undefined ? undefined : readNext(x);
  const headway = h === undefined ? undefined : readHeadway(h);
  if (next === null || headway === null || !(g === undefined || listOf(g, METRO_GAPS.length, (one): one is MetroGap => (METRO_GAPS as readonly unknown[]).includes(one)))) return null;
  return {
    l: l as MetroLine, c, i: i as number, to: [...to], ...(ring !== undefined ? { ring } : {}),
    ...(w ? { w: [...w as number[]] } : {}), ...(named ? { y: [...y as number[]], ks: [...ks] } : {}),
    ...(f !== undefined ? { f } : {}), ...(e !== undefined ? { e } : {}), ...(next ? { x: next } : {}), ...(headway ? { h: headway } : {}), ...(g ? { g: [...g] } : {}),
  };
}

export function readMetro(raw: unknown): MetroWidget | null {
  const { k, v, q, n, d, r, at, w } = (raw ?? {}) as Record<string, unknown>;
  const query = readMetroQuery(q);
  if (k !== 'metro' || v !== 1 || !query || !isReadTime(r) || typeof d !== 'string' || parseDay(d, '2000-01-01') !== d || !optional(at, minute)) return null;
  if (!listOf(n, MAX_STATIONS, (one): one is string => short(one)) || n.length !== query.s.length || !Array.isArray(w) || w.length === 0 || w.length > MAX_WAYS) return null;
  const ways = w.map((one) => readWay(one, query.s));
  return ways.includes(null) ? null : { k, v, q: query, n: [...n], d, r, ...(at !== undefined ? { at } : {}), w: ways as MetroWay[] };
}

export const isOldBoard = ({ d }: MetroWidget, now: number): boolean => minuteOf(d, now) >= METRO_DAY_END;
export const hasLeft = ({ d }: MetroWidget, { at }: ComingTrain, now: number): boolean => minuteOf(d, now) > at;

export function boardFrom(widget: MetroWidget, now: number): number | null {
  if (isOldBoard(widget, now)) return null;
  const clock = minuteOf(widget.d, now);
  if (widget.at !== undefined && widget.at > clock) return widget.at;
  return clock < 0 ? null : clock;
}

export interface ComingTrain {
  at: number;
  kind?: string;
  to?: string;
  live?: true;
}

const trainAt = ({ w = [], y, ks }: MetroWay, n: number): ComingTrain => ({ at: w[n], ...(y && ks ? { kind: ks[y[n]] } : {}) });

function freshNext({ x }: MetroWay, widget: MetroWidget, from: number, now: number): MetroWay['x'] {
  return x && widget.at === undefined && now - widget.r <= DELAY_FRESH_MS && x.d >= from ? x : undefined;
}

export function nextListed(way: MetroWay, widget: MetroWidget, now: number): number | null {
  const from = boardFrom(widget, now);
  if (from === null || !way.w) return null;
  const start = freshNext(way, widget, from, now)?.d ?? from;
  const next = way.w.findIndex((leaves) => leaves >= start);
  return next < 0 ? way.w.length : next;
}

export function comingTrains(way: MetroWay, widget: MetroWidget, now: number): ComingTrain[] {
  const from = boardFrom(widget, now);
  if (from === null) return [];
  const fresh = freshNext(way, widget, from, now);
  const listed = (way.w ?? []).flatMap((leaves, n) => ((fresh ? leaves > fresh.d : leaves >= from) ? [trainAt(way, n)] : []));
  const next: ComingTrain[] = fresh ? [{ at: fresh.d, ...(fresh.to ? { to: fresh.to } : {}), ...(fresh.v ? { live: true } : {}) }] : [];
  return [...next, ...listed].slice(0, COMING);
}

export function wayOver(way: MetroWay, widget: MetroWidget, now: number): boolean {
  const last = Math.max(way.w?.at(-1) ?? -1, way.e ?? -1);
  return last >= 0 && minuteOf(widget.d, now) > last && comingTrains(way, widget, now).length === 0;
}

export function needsRead(widget: MetroWidget, now: number): boolean {
  if (minuteOf(widget.d, now) < 0) return false;
  if (isOldBoard(widget, now) || widget.w.every((way) => wayOver(way, widget, now))) return true;
  return widget.w.some((way) => way.x !== undefined || (way.w === undefined && networkOf(way.l) === 'trtc') || way.g?.some((gap) => gap === 'failed' || gap === 'part'));
}

export interface MetroView { o?: number; p?: number }

export const defaultMetroView = ({ w }: MetroWidget): MetroView => (w.length === 1 && w[0].w ? { o: 0 } : {});

export function readMetroView(raw: unknown, widget: MetroWidget): MetroView {
  const { o, p } = (raw ?? {}) as Record<string, unknown>;
  if (o === undefined) return raw && typeof raw === 'object' ? {} : defaultMetroView(widget);
  const trains = Number.isInteger(o) ? widget.w[o as number]?.w : undefined;
  if (!trains) return defaultMetroView(widget);
  return { o: o as number, ...(Number.isInteger(p) && (p as number) >= 0 && (p as number) < trains.length ? { p: p as number } : {}) };
}

export const metroPageFrom = (from: number, count: number): number => Math.max(0, Math.min(from, count - METRO_PAGE));

export function metroPage(widget: MetroWidget, { o, p }: MetroView, now: number): { way: MetroWay; from: number; total: number; trains: ComingTrain[] } | null {
  const way = o === undefined ? undefined : widget.w[o];
  if (!way?.w) return null;
  const total = way.w.length;
  const from = metroPageFrom(p ?? nextListed(way, widget, now) ?? 0, total);
  return { way, from, total, trains: way.w.slice(from, from + METRO_PAGE).map((_, n) => trainAt(way, from + n)) };
}
