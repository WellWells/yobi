import { BUSY_MAX, BUSY_TIMES, USUAL_VOLUME_DAYS } from '../../../shared/stockChart';
import { mean, round, type TechnicalBar } from './taiwanTechnicals';

export interface CashDividend { date: string; cash: number }

export const TAIWAN_MARKET_INDEX = '^TWII';

const percent = (from: number, to: number): number => round(((to - from) / from) * 100, 2);

function exDividends(
  bars: readonly TechnicalBar[], dividends: readonly CashDividend[], unclosed: readonly string[], start: TechnicalBar, end: TechnicalBar, decimals: number,
): Record<string, unknown> {
  const paid = dividends.filter((one) => one.date > start.date && one.date <= end.date);
  if (paid.length === 0) return {};
  const rows = paid.flatMap(({ date, cash }): Record<string, unknown>[] => {
    const before = bars.filter((bar) => bar.date < date).at(-1);
    if (!before) return [];
    if (unclosed.some((day) => day > before.date && day < date)) return [{ date, cash: round(cash, 4), closeBefore: 'not known', filledOn: 'not known' }];
    const filled = bars.find((bar) => bar.date >= date && bar.date <= end.date && bar.close >= before.close);
    const missing = unclosed.filter((day) => day >= date && day <= (filled ?? end).date);
    const only = missing.length === 0 ? '' : `no close is known for ${missing[0]}${missing.length > 1 ? ` and ${missing.length - 1} more` : ''}`;
    const filledOn = filled ? `${filled.date}${only && `, or before it: ${only}`}` : `not yet${only && ` by the closes there are: ${only}`}`;
    return [{ date, cash: round(cash, 4), closeBefore: round(before.close, decimals), filledOn }];
  });
  const cash = paid.reduce((sum, one) => sum + one.cash, 0);
  return { exDividends: rows, changePctWithDividends: percent(start.close, end.close + cash) };
}

function notableDays(bars: readonly TechnicalBar[], from: string, end: TechnicalBar, lotShares: number, decimals: number): Record<string, unknown>[] {
  const traded: number[] = [];
  const days = bars.flatMap((bar, i) => {
    const usual = traded.length === USUAL_VOLUME_DAYS ? mean(traded) : 0;
    if (bar.volume !== null && traded.push(bar.volume) > USUAL_VOLUME_DAYS) traded.shift();
    if (i === 0 || bar.date < from || bar.date > end.date) return [];
    return [{
      date: bar.date, close: round(bar.close, decimals),
      changePct: bar.afterGap ? null : percent(bars[i - 1].close, bar.close),
      lots: bar.volume === null ? null : round(bar.volume / lotShares, 1),
      timesUsualVolume: usual > 0 && bar.volume !== null ? round(bar.volume / usual, 1) : null,
    }];
  });
  if (days.length < 5) return [];
  const busiest = days.filter((day) => (day.timesUsualVolume ?? 0) >= BUSY_TIMES).sort((a, b) => (b.timesUsualVolume ?? 0) - (a.timesUsualVolume ?? 0)).slice(0, BUSY_MAX);
  const byChange = days.filter((day) => day.changePct !== null).sort((a, b) => (a.changePct ?? 0) - (b.changePct ?? 0));
  return [...new Set([...busiest, ...byChange.slice(0, 1), ...byChange.slice(-1)])].sort((a, b) => a.date.localeCompare(b.date));
}

function marketChange(bars: readonly TechnicalBar[], index: readonly TechnicalBar[] | null, start: TechnicalBar, end: TechnicalBar): Record<string, unknown> {
  const closes = new Map(index?.map((bar) => [bar.date, bar.close]));
  const both = bars.filter((bar) => bar.date >= start.date && bar.date <= end.date && closes.has(bar.date));
  const [first, last] = [both[0], both.at(-1)];
  if (!first || !last || first === last) return { name: '加權指數', changePct: 'not read' };
  const changePct = percent(closes.get(first.date) ?? 0, closes.get(last.date) ?? 0);
  const own = percent(first.close, last.close);
  const ahead = round(own - changePct, 2);
  const whole = first.date === start.date && last.date === end.date;
  const days = `${first.date} to ${last.date}${whole ? '' : `: the days both have a close, in which the share changed ${own}%`}`;
  return { name: '加權指數', changePct, days, share: ahead === 0 ? 'level with the market' : `${ahead > 0 ? 'better' : 'worse'} than the market by ${Math.abs(ahead)} points` };
}

export function taiwanPeriod(bars: readonly TechnicalBar[], opts: {
  from: string; start: TechnicalBar; end: TechnicalBar; dividends: readonly CashDividend[]; unclosed: readonly string[]; index: readonly TechnicalBar[] | null; lotShares: number; decimals: number;
}): Record<string, unknown> {
  const { start, end } = opts;
  const window = bars.filter((bar) => bar.date >= opts.from && bar.date <= end.date);
  const extreme = (pick: (bar: TechnicalBar) => number | null | undefined, better: (a: number, b: number) => boolean): [string, number] | null => {
    let found: [string, number] | null = null;
    for (const bar of window) {
      const value = pick(bar);
      if (value !== null && value !== undefined && (!found || better(value, found[1]))) found = [bar.date, round(value, opts.decimals)];
    }
    return found;
  };
  const notable = notableDays(bars, opts.from, end, opts.lotShares, opts.decimals);
  return {
    market: marketChange(bars, opts.index, start, end),
    ...exDividends(bars, opts.dividends, opts.unclosed, start, end, opts.decimals),
    tradedHigh: extreme((bar) => bar.high, (a, b) => a > b), tradedLow: extreme((bar) => bar.low, (a, b) => a < b),
    ...(notable.length > 0 ? { notableDays: notable } : {}),
  };
}
