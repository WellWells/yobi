import { dayText, isDay } from './stockChart';
import { dominantCode, skyOf, type Sky } from './weatherCodes';

export type WeatherRow = [day: number, hour: number, temp: number | null, chance: number | null, rain: number | null, code?: number | null];

export interface TurnWeatherChart {
  v: 1;
  n: string;
  u: '°C' | '°F';
  p: 'mm' | 'inch';
  h: WeatherRow[];
  s?: 'cwa';
  o?: number[];
}

export const WEATHER_CHARTS_PER_TURN = 3;
const MAX_HOURS = 16 * 25;
const MIN_HOURS = 4;

const within = (value: unknown, low: number, high: number): boolean => value === null || (typeof value === 'number' && value >= low && value <= high);

function isRow(raw: unknown): raw is WeatherRow {
  if (!Array.isArray(raw) || (raw.length !== 5 && raw.length !== 6)) return false;
  const [day, hour, temp, chance, rain, code = null] = raw as unknown[];
  return isDay(day) && Number.isInteger(hour) && (hour as number) >= 0 && (hour as number) <= 23
    && within(temp, -130, 150) && within(chance, 0, 100) && within(rain, 0, 2_000) && within(code, 0, 99);
}

export function readWeatherChart(raw: unknown): TurnWeatherChart | null {
  if (!raw || typeof raw !== 'object') return null;
  const { v, n, u, p, h, s, o } = raw as Record<string, unknown>;
  if (v !== 1 || typeof n !== 'string' || n.length === 0 || n.length > 120) return null;
  if ((u !== '°C' && u !== '°F') || (p !== 'mm' && p !== 'inch')) return null;
  if (!Array.isArray(h) || h.length > MAX_HOURS || !h.every(isRow) || h.filter((row) => row[2] !== null).length < MIN_HOURS) return null;
  if (h.some((row, i) => i > 0 && (row[0] < h[i - 1][0] || (row[0] === h[i - 1][0] && row[1] < h[i - 1][1])))) return null;
  if (h.some((row, i) => i > 1 && row[0] === h[i - 2][0] && row[1] === h[i - 2][1])) return null;
  if (s !== undefined && s !== 'cwa') return null;
  if (o !== undefined) {
    const days = new Set(h.map((row) => row[0]));
    if (!Array.isArray(o) || o.length > days.size || !o.every((day) => days.has(day))) return null;
  }
  return { v: 1, n, u, p, h, ...(s ? { s } : {}), ...(s && o?.length ? { o } : {}) };
}

const readOnce = new WeakMap<object, TurnWeatherChart[]>();
const NONE: TurnWeatherChart[] = [];

export function weatherChartsOf(meta: { wc?: unknown }): TurnWeatherChart[] {
  if (!Array.isArray(meta.wc)) return NONE;
  const held = readOnce.get(meta.wc);
  if (held) return held;
  const charts = meta.wc.slice(0, WEATHER_CHARTS_PER_TURN).map(readWeatherChart).filter((chart) => chart !== null);
  readOnce.set(meta.wc, charts);
  return charts;
}

export function addWeatherChart(charts: readonly TurnWeatherChart[], chart: TurnWeatherChart): TurnWeatherChart[] {
  const held = charts.find((one) => one.n === chart.n && one.u === chart.u);
  if (!held) return [...charts, chart].slice(-WEATHER_CHARTS_PER_TURN);
  const key = (row: WeatherRow): number => row[0] * 100 + row[1];
  const fresh = new Set(chart.h.map(key));
  const kept = held.h.filter((row) => !fresh.has(key(row)));
  const daysOf = (rows: readonly WeatherRow[]): Set<number> => new Set(rows.map((row) => row[0]));
  const [keptDays, freshDays] = [daysOf(kept), daysOf(chart.h)];
  const joined = [...kept, ...chart.h].map((row): WeatherRow => (held.s !== chart.s && keptDays.has(row[0]) && freshDays.has(row[0]) ? [row[0], row[1], row[2], row[3], null, row[5] ?? null] : row));
  const h = joined.sort((a, b) => key(a) - key(b)).slice(-MAX_HOURS);
  const modelled = (of: TurnWeatherChart, day: number): boolean => of.s !== 'cwa' || Boolean(of.o?.includes(day));
  const o = [...daysOf(h)].filter((day) => (keptDays.has(day) && modelled(held, day)) || (freshDays.has(day) && modelled(chart, day)));
  const { s: _source, o: _days, ...rest } = chart;
  const official = chart.s === 'cwa' || (held.s === 'cwa' && kept.length > 0) ? { s: 'cwa' as const, ...(o.length > 0 ? { o } : {}) } : {};
  return charts.map((one) => (one === held ? { ...rest, h, ...official } : one));
}

export function daySpans(dates: readonly string[]): [from: string, to: string][] {
  const spans: [string, string][] = [];
  for (const date of dates) {
    const last = spans.at(-1);
    if (last && Date.parse(date) - Date.parse(last[1]) === 86_400_000) last[1] = date;
    else spans.push([date, date]);
  }
  return spans;
}

export interface WeatherDay {
  date: string;
  high: number | null;
  low: number | null;
  chance: number | null;
  rain: number | null;
}

const chartDays = (chart: TurnWeatherChart): number[] => [...new Set(chart.h.map((row) => row[0]))];

export function weatherDays(chart: TurnWeatherChart): WeatherDay[] {
  return chartDays(chart).map((day) => {
    const rows = chart.h.filter((row) => row[0] === day);
    const of = (column: 2 | 3 | 4): number[] => rows.map((row) => row[column]).filter((value) => value !== null);
    const [temps, chances, rains] = [of(2), of(3), of(4)];
    return {
      date: dayText(day),
      high: temps.length > 0 ? Math.max(...temps) : null, low: temps.length > 0 ? Math.min(...temps) : null,
      chance: chances.length > 0 ? Math.max(...chances) : null,
      rain: rains.length > 0 ? Number(rains.reduce((sum, one) => sum + one, 0).toFixed(chart.p === 'inch' ? 2 : 1)) : null,
    };
  });
}

export const showsChance = (chart: TurnWeatherChart): boolean => chart.h.some((row) => row[3] !== null);

const DAY_PARTS = [['morning', 6, 10], ['noon', 11, 13], ['afternoon', 14, 17], ['evening', 18, 23]] as const;
export type DayPart = (typeof DAY_PARTS)[number][0];

export interface WeatherTile extends WeatherDay {
  part?: DayPart;
  sky: Sky | null;
}

export const skyIn = (rows: readonly WeatherRow[]): Sky | null => skyOf(dominantCode(rows.map((row) => row[5])));

export function weatherTiles(chart: TurnWeatherChart): WeatherTile[] {
  const days = weatherDays(chart);
  if (days.length > 1) return days.map((day) => ({ ...day, sky: skyIn(chart.h.filter((row) => dayText(row[0]) === day.date)) }));
  const parts = DAY_PARTS.flatMap(([part, from, to]) => {
    const h = chart.h.filter((row) => row[1] >= from && row[1] <= to);
    return h.length > 0 ? [{ ...weatherDays({ ...chart, h })[0], part, sky: skyIn(h) }] : [];
  });
  return showsChance(chart) ? parts.filter((part) => part.chance !== null) : parts;
}
