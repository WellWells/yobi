import { addDays, addMonths, daysBetween, parseDay } from './dateSpan';

export type StockChartRow = [number, number, number, number, number, number | null, number | null];

export interface TurnStockChart {
  v: 1;
  s: string;
  n: string;
  d: number;
  f: string;
  x?: 1;
  b: StockChartRow[];
  e?: [number, number][];
  o?: 1;
  m?: number;
  q?: 1;
}

export const STOCK_CHART_MAX_BARS = 1_300;
export const STOCK_CHARTS_PER_TURN = 4;

export const MAX_PRICE_DECIMALS = 8;

export type ChartKind = 'taiwan' | 'share' | 'index' | 'currency';
const SYMBOLS: Record<ChartKind, RegExp> = {
  taiwan: /^\d{4,6}[A-Z]?\.TWO?$/, index: /^\^[A-Z0-9]{1,12}$/, currency: /^[A-Z]{6}=X$/,
  share: /^(?=.*[A-Z])[A-Z0-9]{1,6}(?:[.-][A-Z]{1,3})?$|^\d{4,6}\.(?!TWO?$)[A-Z]{1,3}$/,
};
export function chartKind(symbol: string): ChartKind | null {
  return (['taiwan', 'index', 'currency', 'share'] as const).find((kind) => SYMBOLS[kind].test(symbol)) ?? null;
}

export const USUAL_VOLUME_DAYS = 20;
export const BUSY_TIMES = 2.5;
export const BUSY_MAX = 3;

export const dayNumber = (ymd: string): number => Number(ymd.replaceAll('-', ''));
export const dayText = (n: number): string => `${String(n).slice(0, 4)}-${String(n).slice(4, 6)}-${String(n).slice(6, 8)}`;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const isDay = (v: unknown): v is number => Number.isInteger(v) && String(v).length === 8 && parseDay(dayText(v as number), '2000-01-01') === dayText(v as number);

function isRow(raw: unknown): raw is StockChartRow {
  if (!Array.isArray(raw) || raw.length !== 7) return false;
  const [day, open, high, low, close, lots, index] = raw as unknown[];
  return isDay(day) && [open, high, low, close].every((price) => finite(price) && price > 0)
    && (high as number) >= Math.max(open as number, close as number) && (low as number) <= Math.min(open as number, close as number)
    && (lots === null || (finite(lots) && lots >= 0)) && (index === null || (finite(index) && index > 0));
}

export function readStockChart(raw: unknown): TurnStockChart | null {
  if (!raw || typeof raw !== 'object') return null;
  const { v, s, n, d, f, x, b, e, o, m } = raw as Record<string, unknown>;
  if (v !== 1 || typeof s !== 'string' || !chartKind(s) || typeof n !== 'string' || n.length > 80) return null;
  if (!Number.isInteger(d) || (d as number) < 0 || (d as number) > MAX_PRICE_DECIMALS) return null;
  if (typeof f !== 'string' || parseDay(f, '2000-01-01') !== f) return null;
  if (!Array.isArray(b) || b.length < 2 || b.length > STOCK_CHART_MAX_BARS || !b.every(isRow)) return null;
  if (b.some((row, i) => i > 0 && row[0] <= b[i - 1][0])) return null;
  const paid = e === undefined ? [] : e;
  if (!Array.isArray(paid) || paid.length > 100 || !paid.every((one) => Array.isArray(one) && one.length === 2 && isDay(one[0]) && finite(one[1]) && one[1] > 0)) return null;
  return {
    v: 1, s, n, d: d as number, f, ...(x === 1 ? { x: 1 as const } : {}), b, ...(paid.length > 0 ? { e: paid as [number, number][] } : {}), ...(o === 1 ? { o: 1 as const } : {}),
    ...(Number.isInteger(m) && (m as number) > 0 ? { m: m as number } : {}),
  };
}

const readOnce = new WeakMap<object, TurnStockChart[]>();

export function stockChartsOf(meta: { sc?: unknown }): TurnStockChart[] {
  if (!Array.isArray(meta.sc)) return NO_CHARTS;
  const held = readOnce.get(meta.sc);
  if (held) return held;
  const charts = meta.sc.slice(0, STOCK_CHARTS_PER_TURN).map(readStockChart).filter((chart) => chart !== null);
  readOnce.set(meta.sc, charts);
  return charts;
}
const NO_CHARTS: TurnStockChart[] = [];

export function codeOf(chart: TurnStockChart): string {
  if (chartKind(chart.s) === 'currency') return `${chart.s.slice(0, 3)}/${chart.s.slice(3, 6)}`;
  return chart.s.replace(/\.TWO?$/, '');
}

export function stockChartName(chart: TurnStockChart): string {
  const kind = chartKind(chart.s);
  if (kind === 'currency' || !chart.n) return codeOf(chart);
  return kind === 'index' ? chart.n : `${codeOf(chart)} ${chart.n}`;
}

const LOOKUPS_KEPT = 12;

export function addStockChart(charts: readonly TurnStockChart[], chart: TurnStockChart): TurnStockChart[] {
  const held = charts.find((one) => one.s === chart.s && one.f === chart.f && lastDayOf(one) === lastDayOf(chart));
  if (!held) return [...charts, chart].slice(-LOOKUPS_KEPT);
  return charts.map((one) => (one === held ? chart : one));
}

export function namesStock(chart: TurnStockChart, text: string, names: readonly string[] = []): boolean {
  const folded = text.toLowerCase();
  return (chartKind(chart.s) === 'taiwan' && new RegExp(`(?<![\\d.])${codeOf(chart)}(?!\\d|\\.\\d|\\s*年|[/-]\\d)`, 'i').test(text))
    || [chart.n, ...names].some((name) => name !== '' && folded.includes(name.toLowerCase()));
}

export interface StockDay {
  date: string;
  open: number; high: number; low: number; close: number;
  lots: number | null;
  index: number | null;
  ma20: number | null;
  ma60: number | null;
  changePct: number | null;
  times: number | null;
}

export const percentChange = (from: number, to: number): number => Number((((to - from) / from) * 100).toFixed(2));

export function stockDays(chart: TurnStockChart): StockDay[] {
  const average = (end: number, days: number): number | null => {
    if (end + 1 < days) return null;
    let sum = 0;
    for (let i = end + 1 - days; i <= end; i += 1) sum += chart.b[i][4];
    return sum / days;
  };
  const shares = chart.b.map((row) => Math.round((row[5] ?? 0) * 1_000));
  return chart.b.map(([day, open, high, low, close, lots, index], i) => {
    const before = shares.slice(Math.max(0, i - USUAL_VOLUME_DAYS), i).reduce((sum, count) => sum + count, 0);
    return {
      date: dayText(day), open, high, low, close, lots, index,
      ma20: average(i, 20), ma60: average(i, 60),
      changePct: i > 0 ? percentChange(chart.b[i - 1][4], close) : null,
      times: i >= USUAL_VOLUME_DAYS && before > 0 && lots !== null ? Number((shares[i] / (before / USUAL_VOLUME_DAYS)).toFixed(1)) : null,
    };
  });
}

export const STOCK_RANGES = ['1m', '3m', '6m', '1y'] as const;
export type StockRange = typeof STOCK_RANGES[number] | 'asked';
export const STOCK_LINES = ['ma20', 'ma60', 'index'] as const;
export type StockLine = typeof STOCK_LINES[number];

export interface StockChartView {
  range: StockRange;
  style: 'candle' | 'line';
  hidden: StockLine[];
  picked: string[];
  zoom?: readonly [string, string];
}

const MONTHS: Record<typeof STOCK_RANGES[number], number> = { '1m': 1, '3m': 3, '6m': 6, '1y': 12 };
const SAME_START_DAYS = 5;

export const lastDayOf = (chart: TurnStockChart): string => dayText(chart.b[chart.b.length - 1][0]);

function presetStart(chart: TurnStockChart, range: typeof STOCK_RANGES[number]): string {
  return addMonths(lastDayOf(chart), -MONTHS[range]);
}

function presetAsked(chart: TurnStockChart): typeof STOCK_RANGES[number] | undefined {
  return STOCK_RANGES.find((range) => Math.abs(daysBetween(chart.f, presetStart(chart, range))) <= SAME_START_DAYS);
}

export function stockRanges(chart: TurnStockChart): StockRange[] {
  const first = dayText(chart.b[0][0]);
  const asked = presetAsked(chart);
  const covered = STOCK_RANGES.filter((range) => range === asked || first <= addDays(presetStart(chart, range), SAME_START_DAYS));
  const drawable = chart.f >= first && chart.f < lastDayOf(chart);
  return !asked && (drawable || covered.length === 0) ? ['asked', ...covered] : covered;
}

const BRIEF_SESSIONS = 4;
export const isBrief = (chart: TurnStockChart): boolean => chart.b.filter((row) => dayText(row[0]) > chart.f).length < BRIEF_SESSIONS;

function firstRange(chart: TurnStockChart): StockRange {
  const preset = presetAsked(chart);
  if (preset) return preset;
  const ranges = stockRanges(chart);
  if (isBrief(chart)) return ranges.find((range) => range !== 'asked') ?? ranges[0];
  return ranges[0] === 'asked' ? 'asked' : ranges[ranges.length - 1];
}

export const onlyLine = (chart: TurnStockChart): boolean => chartKind(chart.s) === 'currency';

export function defaultStockView(chart: TurnStockChart): StockChartView {
  return { range: firstRange(chart), style: onlyLine(chart) ? 'line' : 'candle', hidden: chart.o ? [] : ['index'], picked: [] };
}

export function readStockView(raw: unknown, chart: TurnStockChart): StockChartView {
  const view = defaultStockView(chart);
  if (!raw || typeof raw !== 'object') return view;
  const { range, style, hidden, picked, zoom } = raw as Record<string, unknown>;
  const days = new Set(chart.b.map((row) => dayText(row[0])));
  const [from, to] = Array.isArray(zoom) ? zoom as unknown[] : [];
  return {
    range: stockRanges(chart).find((one) => one === range) ?? view.range,
    style: style === 'line' || onlyLine(chart) ? 'line' : 'candle',
    hidden: Array.isArray(hidden) ? STOCK_LINES.filter((line) => hidden.includes(line)) : view.hidden,
    picked: Array.isArray(picked) ? [...new Set(picked.filter((day): day is string => typeof day === 'string' && days.has(day)))].slice(0, 2).sort() : [],
    ...(typeof from === 'string' && typeof to === 'string' && days.has(from) && days.has(to) ? { zoom: [from, to] as const } : {}),
  };
}

export function daysInRange(chart: TurnStockChart, days: StockDay[], range: StockRange): StockDay[] {
  const start = range === 'asked' || range === presetAsked(chart) ? chart.f : presetStart(chart, range);
  let first = 0;
  days.forEach((day, i) => { if (day.date <= start) first = i; });
  return days.slice(Math.min(first, days.length - 2));
}

export const MIN_ZOOM_DAYS = 5;

export interface DaySpan { from: number; count: number }

export function zoomedSpan(ranged: readonly StockDay[], zoom: StockChartView['zoom']): DaySpan {
  const whole = { from: 0, count: ranged.length };
  if (!zoom) return whole;
  const [from, to] = zoom.map((date) => ranged.findIndex((day) => day.date === date));
  return from < 0 || to - from + 1 < MIN_ZOOM_DAYS ? whole : { from, count: to - from + 1 };
}

export function shownDays(chart: TurnStockChart, days: StockDay[], view: StockChartView): StockDay[] {
  const ranged = daysInRange(chart, days, view.range);
  const { from, count } = zoomedSpan(ranged, view.zoom);
  return count === ranged.length ? ranged : ranged.slice(from, from + count);
}

const dayAt = (share: number, count: number): number => Math.max(0, Math.min(count - 1, Math.floor(share * count)));

export function zoomSpan(span: DaySpan, total: number, factor: number, share: number): DaySpan & { day: number } {
  const count = Math.min(total, Math.max(Math.min(MIN_ZOOM_DAYS, total), Math.round(span.count / factor)));
  const held = span.from + dayAt(share, span.count);
  const from = Math.max(0, Math.min(total - count, held - dayAt(share, count)));
  return { from, count, day: held - from };
}

export function withSpan(view: StockChartView, ranged: readonly StockDay[], { from, count }: DaySpan): StockChartView {
  return { ...view, zoom: count >= ranged.length ? undefined : [ranged[from].date, ranged[from + count - 1].date] };
}

export interface StockMove {
  from: StockDay;
  to: StockDay;
  change: number;
  changePct: number;
  withDividendsPct: number | null;
  indexPct: number | null;
  gap: number | null;
  indexDays?: [string, string];
}

export function stockMove(chart: TurnStockChart, from: StockDay, to: StockDay): StockMove {
  const changePct = percentChange(from.close, to.close);
  const cash = (chart.e ?? []).reduce((sum, [day, paid]) => (dayText(day) > from.date && dayText(day) <= to.date ? sum + paid : sum), 0);
  const both = chart.b.filter(([day, , , , , , index]) => index !== null && dayText(day) >= from.date && dayText(day) <= to.date);
  const [first, last] = [both[0], both.at(-1)];
  const compared = first && last && first !== last
    ? { indexPct: percentChange(first[6] ?? 0, last[6] ?? 0), own: percentChange(first[4], last[4]), days: [dayText(first[0]), dayText(last[0])] as [string, string] } : null;
  return {
    from, to,
    change: Number((to.close - from.close).toFixed(chart.d)),
    changePct,
    withDividendsPct: cash > 0 ? percentChange(from.close, to.close + cash) : null,
    indexPct: compared?.indexPct ?? null,
    gap: compared ? Number((compared.own - compared.indexPct).toFixed(2)) : null,
    ...(compared && (compared.days[0] !== from.date || compared.days[1] !== to.date) ? { indexDays: compared.days } : {}),
  };
}

export function withRange(chart: TurnStockChart, days: StockDay[], view: StockChartView, range: StockRange): StockChartView {
  const [first] = daysInRange(chart, days, range);
  return { ...view, range, zoom: undefined, picked: view.picked.filter((day) => day >= first.date) };
}

export const stillOpen = (chart: TurnStockChart, day: StockDay): boolean => chart.x === 1 && day.date === lastDayOf(chart);

export function pickedMove(chart: TurnStockChart, days: readonly StockDay[], view: StockChartView): StockMove | null {
  const [from, to] = view.picked.map((date) => days.find((day) => day.date === date));
  return from && to ? stockMove(chart, from, to) : null;
}

export function busyDays(shown: readonly StockDay[]): StockDay[] {
  return shown.filter((day) => (day.times ?? 0) >= BUSY_TIMES).sort((a, b) => (b.times ?? 0) - (a.times ?? 0)).slice(0, BUSY_MAX);
}

export function dividendsShown(chart: TurnStockChart, shown: readonly StockDay[]): { day: StockDay; cash: number }[] {
  return (chart.e ?? []).flatMap(([on, cash]) => {
    const date = dayText(on);
    const day = date >= shown[0].date ? shown.find((one) => one.date >= date) : undefined;
    return day ? [{ day, cash }] : [];
  });
}

export const weekNumber = (ymd: string): number => Math.floor((daysBetween('1970-01-01', ymd) + 3) / 7);

export function weeksOf(shown: readonly StockDay[]): { first: number; last: number; open: number; high: number; low: number; close: number }[] {
  const weeks: { monday: number; first: number; last: number; open: number; high: number; low: number; close: number }[] = [];
  shown.forEach((day, i) => {
    const monday = weekNumber(day.date);
    const week = weeks.at(-1);
    if (week?.monday !== monday) {
      weeks.push({ monday, first: i, last: i, open: day.open, high: day.high, low: day.low, close: day.close });
      return;
    }
    week.last = i;
    week.high = Math.max(week.high, day.high);
    week.low = Math.min(week.low, day.low);
    week.close = day.close;
  });
  return weeks;
}

