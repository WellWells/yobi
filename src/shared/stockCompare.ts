import {
  chartKind, dayText, daysInRange, defaultStockView, isBrief, lastDayOf, percentChange, stockDays, stockRanges, STOCK_RANGES,
  type StockRange, type TurnStockChart,
} from './stockChart';

export interface CompareView {
  range: StockRange;
  hidden: string[];
  alone: string;
}

export const INDEX_LINE = 'index';

export interface CompareLine {
  id: string;
  slot: number | null;
  values: (number | null)[];
  from: number;
  to: number;
  fromDay: string;
  toDay: string;
  changePct: number;
  withDividendsPct: number | null;
}

export interface Comparison {
  days: string[];
  lines: CompareLine[];
}

export function compareRanges(charts: readonly TurnStockChart[]): StockRange[] {
  const each = charts.map(stockRanges);
  const common: StockRange[] = STOCK_RANGES.filter((range) => each.every((ranges) => ranges.includes(range)));
  const asked = charts.some((chart, i) => each[i].includes('asked') && !isBrief(chart));
  return asked || common.length === 0 ? ['asked', ...common] : common;
}

export function defaultCompareView(charts: readonly TurnStockChart[]): CompareView {
  const ranges = compareRanges(charts);
  const own = charts.map((chart) => defaultStockView(chart).range);
  const range = ranges.find((one) => own.includes(one)) ?? ranges[ranges.length - 1];
  return { range, hidden: charts.some((chart) => chart.o) ? [] : [INDEX_LINE], alone: '' };
}

export function readCompareView(raw: unknown, charts: readonly TurnStockChart[]): CompareView {
  const view = defaultCompareView(charts);
  if (!raw || typeof raw !== 'object') return view;
  const { range, hidden, alone } = raw as Record<string, unknown>;
  const ids = [...charts.map((chart) => chart.s), INDEX_LINE];
  return {
    range: compareRanges(charts).find((one) => one === range) ?? view.range,
    hidden: Array.isArray(hidden) ? ids.filter((id) => hidden.includes(id)) : view.hidden,
    alone: charts.find((chart) => chart.s === alone)?.s ?? '',
  };
}

interface Closes { date: string; close: number }

const closesOf = (chart: TurnStockChart): Closes[] => chart.b.map((row) => ({ date: dayText(row[0]), close: row[4] }));
const indexOf = (chart: TurnStockChart): Closes[] => chart.b.flatMap((row) => (row[6] === null ? [] : [{ date: dayText(row[0]), close: row[6] }]));

function line(id: string, slot: number | null, closes: Closes[], start: string, days: readonly string[], paid: [number, number][]): CompareLine | null {
  if (closes.length === 0 || closes[0].date > start) return null;
  let at = 0;
  while (at + 1 < closes.length && closes[at + 1].date <= start) at += 1;
  const base = closes[at];
  const values = days.map((day) => {
    while (at + 1 < closes.length && closes[at + 1].date <= day) at += 1;
    return percentChange(base.close, closes[at].close);
  });
  const to = closes[at];
  const cash = paid.reduce((sum, [day, one]) => (dayText(day) > base.date && dayText(day) <= to.date ? sum + one : sum), 0);
  return {
    id, slot, values, from: base.close, to: to.close, fromDay: base.date, toDay: to.date, changePct: percentChange(base.close, to.close),
    withDividendsPct: cash > 0 ? percentChange(base.close, to.close + cash) : null,
  };
}

export function comparison(charts: readonly TurnStockChart[], range: StockRange): Comparison {
  const start = charts.map((chart) => daysInRange(chart, stockDays(chart), range)[0].date).reduce((latest, day) => (day > latest ? day : latest));
  const days = [...new Set(charts.flatMap((chart) => chart.b.map((row) => dayText(row[0]))))].filter((day) => day >= start).sort();
  const lines = charts.map((chart, slot) => line(chart.s, slot, closesOf(chart), start, days, chart.e ?? []));
  const withIndex = charts.some((chart) => chart.s === '^TWII') ? undefined : charts.find((chart) => chartKind(chart.s) === 'taiwan' && chart.b.some((row) => row[6] !== null));
  const index = withIndex ? line(INDEX_LINE, null, indexOf(withIndex), start, days, []) : null;
  return { days, lines: [...lines, index].filter((one) => one !== null) };
}

export const carriesCloses = ({ days, lines }: Comparison): boolean => lines.some((one) => one.fromDay !== days[0] || one.toDay !== days[days.length - 1]);

export const compareEnd = (charts: readonly TurnStockChart[]): string => charts.map(lastDayOf).reduce((a, b) => (b > a ? b : a));
