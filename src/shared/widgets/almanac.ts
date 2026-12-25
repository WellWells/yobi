import { addDays, parseDay } from '../dateSpan';

export interface AlmanacQuery {
  k: 'almanac';
  m: string;
  s: 'hant' | 'hans';
}

export interface AlmanacCell {
  t: string;
  g?: 'month' | 'term' | 'festival';
  o?: 'off' | 'work';
}

export interface AlmanacEntry {
  lunar: string;
  year: string;
  zodiac: string;
  month: string;
  day: string;
  term: string;
  termDay: number;
  festival: string;
  type: string;
  duty: string;
  yi: string[];
  ji: string[];
  hours: string[];
  clash: string;
  evil: string;
  officer: string;
  mansion: string;
  joy: string;
  wealth: string;
  nayin: string;
  lucky: string[];
  unlucky: string[];
  pengzu: string[];
  fetus: string;
}

export interface AlmanacWidget {
  k: 'almanac';
  v: 1;
  q: AlmanacQuery;
  d: string;
  c: AlmanacCell[];
  e: Record<string, AlmanacEntry>;
  h?: { d: string[]; w: string[] };
  u?: 1;
}

export const ALMANAC_CELLS = 42;
export const ALMANAC_FIRST_YEAR = 1900;
export const ALMANAC_LAST_YEAR = 2100;
const ALMANAC_FOUND_MAX = 366;

const text = (v: unknown, max = 30): v is string => typeof v === 'string' && v.length <= max;
const texts = (v: unknown, max: number, each = 30): v is string[] => Array.isArray(v) && v.length <= max && v.every((one) => text(one, each));
const isoDay = (v: unknown): v is string => typeof v === 'string' && parseDay(v, '2000-01-01') === v;

export function gridStart(month: string): string {
  const first = `${month}-01`;
  return addDays(first, -new Date(`${first}T00:00:00Z`).getUTCDay());
}

export function otherMonth(month: string, by: number): string | null {
  const total = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by;
  const year = Math.floor(total / 12);
  return year < ALMANAC_FIRST_YEAR || year > ALMANAC_LAST_YEAR ? null : `${year}-${String(total - year * 12 + 1).padStart(2, '0')}`;
}

export function readAlmanacQuery(raw: unknown): AlmanacQuery | null {
  if (!raw || typeof raw !== 'object') return null;
  const { k, m, s } = raw as Record<string, unknown>;
  if (k !== 'almanac' || typeof m !== 'string' || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(m) || otherMonth(m, 0) === null || (s !== 'hant' && s !== 'hans')) return null;
  return { k, m, s };
}

function readCell(raw: unknown): AlmanacCell | null {
  if (!raw || typeof raw !== 'object') return null;
  const { t, g, o } = raw as Record<string, unknown>;
  if (!text(t, 12) || (g !== undefined && !['month', 'term', 'festival'].includes(g as string)) || (o !== undefined && o !== 'off' && o !== 'work')) return null;
  return { t, ...(g ? { g: g as AlmanacCell['g'] } : {}), ...(o ? { o: o as AlmanacCell['o'] } : {}) };
}

const TEXTS = ['lunar', 'year', 'zodiac', 'month', 'day', 'term', 'festival', 'type', 'duty', 'clash', 'evil', 'officer', 'mansion', 'joy', 'wealth', 'nayin', 'fetus'] as const;
const LISTS = ['yi', 'ji', 'hours', 'lucky', 'unlucky', 'pengzu'] as const;

function readEntry(raw: unknown): AlmanacEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Record<string, unknown>;
  if (!TEXTS.every((key) => text(entry[key])) || !LISTS.every((key) => texts(entry[key], 80)) || !Number.isInteger(entry.termDay)) return null;
  return Object.fromEntries([...TEXTS, ...LISTS, 'termDay' as const].map((key) => [key, entry[key]])) as unknown as AlmanacEntry;
}

export function readAlmanac(raw: unknown): AlmanacWidget | null {
  if (!raw || typeof raw !== 'object') return null;
  const { k, v, q, d, c, e, h, u } = raw as Record<string, unknown>;
  const query = readAlmanacQuery(q);
  if (k !== 'almanac' || v !== 1 || !query || !isoDay(d) || d.slice(0, 7) !== query.m) return null;
  if (!Array.isArray(c) || c.length !== ALMANAC_CELLS || !e || typeof e !== 'object') return null;
  const cells = c.map(readCell);
  const days = Object.entries(e);
  if (cells.includes(null) || days.length > ALMANAC_CELLS || !days.every(([day]) => isoDay(day))) return null;
  const entries = days.map(([day, one]) => [day, readEntry(one)] as const);
  if (entries.some(([, one]) => one === null) || !entries.some(([day]) => day === d)) return null;
  const found = h === undefined ? undefined : h as Record<string, unknown> | null;
  if (found !== undefined && !(found && Array.isArray(found.d) && found.d.length > 0 && found.d.length <= ALMANAC_FOUND_MAX && found.d.every(isoDay) && texts(found.w, 14, 60))) return null;
  return {
    k, v, q: query, d, c: cells as AlmanacCell[], e: Object.fromEntries(entries) as Record<string, AlmanacEntry>,
    ...(found ? { h: { d: [...found.d as string[]], w: [...found.w as string[]] } } : {}), ...(u === 1 ? { u: 1 as const } : {}),
  };
}

export function joinAlmanac(older: AlmanacWidget, newer: AlmanacWidget, today: string): AlmanacWidget | null {
  const [was, now] = [older, newer].map(({ h }) => h?.w.join('\n') ?? '');
  if (was && now && was !== now) return null;
  const olderFirst = (older.d >= today) === (newer.d >= today) ? older.d <= newer.d : older.d >= today;
  const kept = was && (!now || olderFirst) ? older : newer;
  const other = kept === older ? newer : older;
  const e = other.q.m === kept.q.m ? { ...other.e, ...kept.e } : kept.e;
  if (was !== now) return { ...kept, e };
  const days = [...new Set([older, newer].flatMap(({ d, h }) => h?.d ?? [d]))].sort();
  if (days.length > ALMANAC_FOUND_MAX) return null;
  return { ...kept, e, ...(days.length > 1 || was ? { h: { d: days, w: kept.h?.w ?? [] } } : {}) };
}

export interface AlmanacView { d: string }

export const defaultAlmanacView = (widget: AlmanacWidget): AlmanacView => ({ d: widget.d });

export function readAlmanacView(raw: unknown, widget: AlmanacWidget): AlmanacView {
  const d = (raw as { d?: unknown } | null)?.d;
  return typeof d === 'string' && Object.hasOwn(widget.e, d) ? { d } : defaultAlmanacView(widget);
}
