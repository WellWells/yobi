import { FlowUserError } from '../userError';
import { BROWSER_UA, fetchJson } from './skillFetch';
import { addDays, epochSecOf } from './dateSpan';
import { MAX_HISTORY_YEARS, readHistoryWindow, type HistoryRequest } from '../../../shared/lookupDateWindows';
import { exchangeDateOf, exchangeOffsetSec, marketSession, utcOffsetLabel } from './quoteTime';
import type { YahooMeta } from './quoteTime';
import { parseNumberField } from './numberField';
import { changedFrom, isSameClose, type CorporateEvents } from './previousClose';
import { taiwanPeriod, type CashDividend } from './taiwanPeriod';
import { isTaiwanSecurity, TECHNICAL_LOOKBACK_DAYS, taiwanTechnicals } from './taiwanTechnicals';

export { MAX_HISTORY_YEARS, type HistoryRequest };
export const HISTORY_LOOKBACK_DAYS = 21;

function badPeriod(value: string): FlowUserError {
  return new FlowUserError(
    'flow.error.marketPeriod', { value },
    `Cannot read the period "${value}". Use 5d, 1mo, 6mo, 1y, ytd, a start date, or YYYY-MM-DD..YYYY-MM-DD.`,
  );
}

export function badMarketDate(value: string): FlowUserError {
  const years = String(MAX_HISTORY_YEARS);
  return new FlowUserError(
    'flow.error.marketDate', { value, years },
    `Cannot use the date "${value}". Use YYYY-MM-DD, today or earlier, within the last ${years} years.`,
  );
}

export function readHistoryRequest(config: Record<string, string>, now: Date): HistoryRequest | null {
  const window = readHistoryWindow(config, now);
  if (window.ok) return window.request;
  throw window.reason === 'period' ? badPeriod(window.value) : badMarketDate(window.value);
}

export interface HistoryBar {
  date: string; close: number; volume: number | null; open?: number | null; high: number | null; low: number | null;
  afterGap?: true;
}

export interface UnclosedDay { date: string; volume: number | null }

export interface HistoryData {
  meta: YahooMeta; bars: HistoryBar[]; intradayLast: boolean; dividends?: CashDividend[]; unclosed?: UnclosedDay[];
  whole?: HistoryData;
}

interface ChartResult {
  meta?: YahooMeta;
  timestamp?: unknown[];
  events?: CorporateEvents;
  indicators?: { quote?: Array<Record<string, unknown[] | undefined>> };
}

const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

interface RawBar { ts: number | null; open: number | null; high: number | null; low: number | null; close: number | null; volume: number | null }

function withQuotedCloses(raw: readonly RawBar[], meta: YahooMeta, price: (v: unknown) => number | null, exDays: ReadonlySet<string>): RawBar[] {
  const traded = parseNumberField(meta.regularMarketTime);
  const at = traded === null ? -1 : raw.map((bar) => (bar.ts === null ? '' : exchangeDateOf(meta, bar.ts))).lastIndexOf(exchangeDateOf(meta, traded));
  if (at === -1) return [...raw];
  const bars = [...raw];
  const last = bars[at];
  if (last.close === null) {
    bars[at] = {
      ...last, close: price(meta.regularMarketPrice), high: last.high ?? price(meta.regularMarketDayHigh), low: last.low ?? price(meta.regularMarketDayLow),
      volume: last.volume ?? finite(meta.regularMarketVolume),
    };
  }
  const before = bars[at - 1];
  const from = price(changedFrom(meta));
  const known = bars.slice(0, at).filter((bar) => bar.close !== null).at(-1)?.close ?? null;
  const day = last.ts === null ? '' : exchangeDateOf(meta, last.ts);
  if (before && before.close === null && before.volume !== 0 && !exDays.has(day) && from !== null && known !== null) {
    bars[at - 1] = isSameClose(from, known) && !before.volume ? { ...before, volume: 0 } : { ...before, close: from };
  }
  return bars;
}

export function cleanBars(result: ChartResult, nowSec: number): HistoryData {
  const meta = result.meta ?? {};
  const q = result.indicators?.quote?.[0] ?? {};
  const taiwan = meta.exchangeTimezoneName === 'Asia/Taipei';
  const price = (v: unknown): number | null => {
    const value = finite(v);
    return value !== null && taiwan ? Number(value.toFixed(4)) : value;
  };
  const dayOf = (one: { date?: unknown }): string[] => (finite(one.date) === null ? [] : [exchangeDateOf(meta, one.date as number)]);
  const exDays = new Set([...Object.values(result.events?.dividends ?? {}), ...Object.values(result.events?.splits ?? {})].flatMap(dayOf));
  const raw = withQuotedCloses((result.timestamp ?? []).map((ts, i): RawBar => ({
    ts: finite(ts),
    open: price(q.open?.[i]), high: price(q.high?.[i]), low: price(q.low?.[i]),
    close: price(q.close?.[i]), volume: finite(q.volume?.[i]),
  })), meta, price, exDays);
  const hasVolume = raw.some((b) => (b.volume ?? 0) > 0);
  const byDate = new Map<string, HistoryBar>();
  const noClose = new Map<string, UnclosedDay>();
  let gap = false;
  for (const b of raw) {
    if (b.ts === null) continue;
    if (b.close === null) {
      if (b.volume === 0) continue;
      gap = true;
      const date = exchangeDateOf(meta, b.ts);
      noClose.set(date, { date, volume: b.volume });
      continue;
    }
    const flat = b.open === b.close && b.high === b.close && b.low === b.close;
    if (hasVolume && !b.volume && flat) continue;
    const date = exchangeDateOf(meta, b.ts);
    byDate.delete(date);
    byDate.set(date, { date, close: b.close, volume: b.volume, open: b.open, high: b.high, low: b.low, ...(gap ? { afterGap: true as const } : {}) });
    gap = false;
  }
  const bars = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const traded = parseNumberField(meta.regularMarketTime);
  const last = bars.at(-1);
  const unclosed = hasVolume && traded !== null ? [...noClose.values()].filter(({ date }) => !byDate.has(date) && date <= exchangeDateOf(meta, traded)) : [];
  const intradayLast = !!last && traded !== null && marketSession(meta, nowSec) === 'open'
    && last.date === exchangeDateOf(meta, traded);
  const dividends = Object.values(result.events?.dividends ?? {}).flatMap((one): CashDividend[] => {
    const cash = finite(one.amount);
    return cash !== null && cash > 0 ? dayOf(one).map((date) => ({ date, cash })) : [];
  }).sort((a, b) => a.date.localeCompare(b.date));
  return { meta, bars, intradayLast, ...(dividends.length > 0 ? { dividends } : {}), ...(unclosed.length > 0 ? { unclosed } : {}) };
}

function since(result: ChartResult, sec: number): ChartResult {
  const kept = (result.timestamp ?? []).map((ts) => typeof ts !== 'number' || ts >= sec);
  const cut = (values: unknown[] | undefined): unknown[] | undefined => values?.filter((_, i) => kept[i]);
  return {
    ...result,
    timestamp: cut(result.timestamp),
    events: {
      dividends: Object.fromEntries(Object.entries(result.events?.dividends ?? {}).filter(([, one]) => typeof one.date !== 'number' || one.date >= sec)),
      splits: result.events?.splits,
    },
    indicators: { quote: result.indicators?.quote?.map((quote) => Object.fromEntries(Object.entries(quote).map(([key, values]) => [key, cut(values)]))) },
  };
}

export const HISTORY_NOT_FOUND = 'not-found';

function isNotFound(error: unknown): boolean {
  return !!error && typeof error === 'object' && (error as { code?: unknown }).code === 'Not Found';
}

export async function fetchHistory(
  symbol: string, req: HistoryRequest, timeoutMs: number, nowSec: number, wideFrom?: string,
): Promise<HistoryData | typeof HISTORY_NOT_FOUND | null> {
  const own = epochSecOf(addDays(req.fetchFrom, -(isTaiwanSecurity(symbol) ? TECHNICAL_LOOKBACK_DAYS : HISTORY_LOOKBACK_DAYS)));
  const period1 = wideFrom ? Math.min(own, epochSecOf(addDays(wideFrom, -TECHNICAL_LOOKBACK_DAYS))) : own;
  const period2 = epochSecOf(addDays(req.fetchTo, 2));
  let notFound = false;
  for (const host of ['query1', 'query2']) {
    try {
      const url = `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${period1}&period2=${period2}&interval=1d${isTaiwanSecurity(symbol) ? '&events=div,split' : ''}`;
      const data = await fetchJson(url, timeoutMs, { 'User-Agent': BROWSER_UA }) as { chart?: { error?: unknown; result?: ChartResult[] } };
      const result = data.chart?.result?.[0];
      if (!data.chart?.error && result?.meta) {
        return wideFrom ? { ...cleanBars(since(result, own), nowSec), whole: cleanBars(result, nowSec) } : cleanBars(result, nowSec);
      }
      if (isNotFound(data.chart?.error)) notFound = true;
    } catch (err) {
      if (err instanceof Error && err.message === 'HTTP 404') notFound = true;
    }
  }
  return notFound ? HISTORY_NOT_FOUND : null;
}

export function historyDecimals(bars: HistoryBar[], min: number): number {
  const closes = bars.map((b) => Math.abs(b.close)).filter((v) => v > 0);
  if (closes.length === 0) return min;
  const smallest = closes.reduce((a, b) => (b < a ? b : a));
  return Math.min(12, Math.max(min, 5 - Math.floor(Math.log10(smallest))));
}

export function historySeriesCap(symbols: number): number {
  return symbols <= 1 ? 30 : Math.max(6, Math.floor(36 / symbols));
}

export function downsample<T extends { close: number }>(bars: T[], cap: number): T[] {
  if (cap <= 0) return [];
  if (bars.length <= cap) return bars;
  const picked = new Set<number>();
  for (let i = 0; i < cap; i++) picked.add(Math.round(i * (bars.length - 1) / Math.max(1, cap - 1)));
  let hi = 0;
  let lo = 0;
  bars.forEach((b, i) => {
    if (b.close > bars[hi].close) hi = i;
    if (b.close < bars[lo].close) lo = i;
  });
  picked.add(hi).add(lo);
  return [...picked].sort((a, b) => a - b).map((i) => bars[i]);
}

export interface SummaryOptions {
  decimals: number;
  seriesCap: number;
  nowSec: number;
  quote?: string;
  amount?: number;
  taiwan?: 'brief' | { lotShares: number; index: readonly HistoryBar[] | null };
  amountDecimals?: number;
  dated?: HistoryData;
}

const UNCLOSED_NAMED = 5;
const namedDays = (days: readonly string[]): string => `${days.slice(0, UNCLOSED_NAMED).join(', ')}${days.length > UNCLOSED_NAMED ? ` and ${days.length - UNCLOSED_NAMED} more` : ''}`;

export interface HistorySummary {
  json: Record<string, unknown>;
  startDate: string;
  endDate: string;
  startClose: number;
  endClose: number;
  changePct: number | null;
  dateClose: number | null;
}

export function windowEnd(req: HistoryRequest, meta: YahooMeta, nowSec: number): string {
  if (!req.openEnd) return req.to;
  const exchangeToday = exchangeDateOf(meta, nowSec);
  return exchangeToday > req.to ? exchangeToday : req.to;
}

export function dateReached(req: HistoryRequest, meta: YahooMeta, nowSec: number): boolean {
  return !req.date || req.date <= windowEnd({ ...req, to: req.fetchTo, openEnd: true }, meta, nowSec);
}

function lastOnOrBefore(bars: HistoryBar[], date: string): HistoryBar | null {
  let found: HistoryBar | null = null;
  for (const b of bars) {
    if (b.date > date) break;
    found = b;
  }
  return found;
}

export function summarizeHistory(data: HistoryData, req: HistoryRequest, opts: SummaryOptions): HistorySummary | null {
  const to = windowEnd(req, data.meta, opts.nowSec);
  const before = lastOnOrBefore(data.bars, req.from < to ? req.from : to);
  let window = data.bars.filter((b) => b.date >= req.from && b.date <= to);
  const noTradingDay = window.length === 0;
  if (noTradingDay) {
    if (!before) return null;
    window = [before];
  }
  const r = (v: number): number => Number(v.toFixed(opts.decimals));
  const pct = (a: number, b: number): number | null => (a ? Number(((b - a) / a * 100).toFixed(2)) : null);
  const start = before ?? window[0];
  const end = window[window.length - 1];
  const intraday = data.intradayLast && !noTradingDay && end === data.bars[data.bars.length - 1];
  let high = window[0];
  let low = window[0];
  for (const b of window) {
    if (b.close > high.close) high = b;
    if (b.close < low.close) low = b;
  }
  const missing = (data.unclosed ?? []).filter(({ date }) => date > start.date && date <= to);
  const pair = (b: HistoryBar): [string, number] => [b.date, r(b.close)];
  const zone = typeof data.meta.exchangeTimezoneName === 'string' ? data.meta.exchangeTimezoneName : '';
  const offset = utcOffsetLabel(exchangeOffsetSec(data.meta, opts.nowSec));
  const json: Record<string, unknown> = {
    source: 'Yahoo Finance',
    from: req.from,
    to,
    timezone: zone ? `${zone} (${offset})` : offset,
    points: noTradingDay ? 0 : window.length,
    values: intraday ?'daily closes; the last is today\'s intraday price' : 'daily closes',
  };
  const unknown = namedDays(missing.map(({ date }) => date));
  if (noTradingDay) {
    json.note = missing.length > 0 ? `no close is known for ${unknown}, which may have been traded; the latest value before it is shown`
      : `no trading day from ${req.from} to ${to}; the latest value before it is shown`;
  } else if (missing.length > 0) json.closesNotKnown = unknown;
  if (opts.quote) json.quote = opts.quote;
  Object.assign(json, {
    start: pair(start), end: pair(end),
    change: r(end.close - start.close), changePct: pct(start.close, end.close),
    high: pair(high), low: pair(low),
  });
  const days = [...(noTradingDay ? [] : window), ...missing.filter(({ date }) => date >= req.from)];
  const counted = days.filter(({ volume }) => volume !== null).length;
  if (data.bars.some((b) => (b.volume ?? 0) > 0) && (days.length === 0 || counted > 0)) {
    const total = days.reduce((sum, { volume }) => sum + (volume ?? 0), 0);
    const dailyAvg = counted === 0 ? 0 : Math.round(total / counted);
    const known = counted === days.length ? {} : { daysCounted: `${counted} of ${days.length}, the others' volume is not known` };
    json.volume = { total, dailyAvg, ...known, ...(typeof opts.taiwan === 'object' ? { dailyAvgLots: Number((dailyAvg / opts.taiwan.lotShares).toFixed(1)) } : {}) };
  }
  const technical = opts.taiwan && !noTradingDay
    ? taiwanTechnicals(data.bars.filter((b) => b.date <= end.date), { decimals: opts.decimals, intraday, brief: opts.taiwan === 'brief' }) : null;
  if (technical) json.technical = technical;
  if (typeof opts.taiwan === 'object' && !noTradingDay) {
    Object.assign(json, taiwanPeriod(data.bars, { from: req.from, start, end, dividends: data.dividends ?? [], unclosed: (data.unclosed ?? []).map(({ date }) => date), ...opts.taiwan, decimals: opts.decimals }));
  }
  let dateClose: number | null = null;
  if (req.date) {
    const { bars, unclosed } = opts.dated ?? data;
    const at = lastOnOrBefore(bars, req.date);
    const lost = at ? (unclosed ?? []).flatMap(({ date }) => (date > at.date && date <= (req.date ?? '') ? [date] : [])) : [];
    dateClose = at ? r(at.close) : null;
    json.at = at
      ? {
          requested: req.date, date: at.date, close: r(at.close),
          changeToEnd: r(end.close - at.close), changePctToEnd: pct(at.close, end.close),
          ...(opts.amount !== undefined
            ? { converted: Number((opts.amount * at.close).toFixed(opts.amountDecimals ?? opts.decimals)) }
            : {}),
          ...(lost.length > 0 ? { note: `no close is known for ${namedDays(lost)}; this is the last one before it` } : {}),
        }
      : { requested: req.date, date: null, close: null };
  }
  const series = noTradingDay ? [] : downsample(window, opts.seriesCap);
  if (series.length > 0) json.series = series.map(pair);
  return {
    json,
    startDate: start.date,
    endDate: end.date,
    startClose: r(start.close),
    endClose: r(end.close),
    changePct: pct(start.close, end.close),
    dateClose,
  };
}
