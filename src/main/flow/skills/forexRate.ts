import { BROWSER_UA, fetchJson } from './skillFetch';
import { formatUtcStamp, marketSession, quoteTimeOf } from './quoteTime';
import type { MarketSession } from './quoteTime';
import { fetchHistory, HISTORY_NOT_FOUND, type HistoryBar, type HistoryData, type HistoryRequest } from './marketHistory';

export interface ForexQuote {
  rate: number;
  asOf: string;
  at: number | null;
  previousClose: number | null;
  session: MarketSession;
  daily?: true;
}

async function yahooQuote(base: string, target: string, timeoutMs: number): Promise<ForexQuote | null> {
  for (const host of ['query1', 'query2']) {
    try {
      const symbol = encodeURIComponent(`${base}${target}=X`);
      const url = `https://${host}.finance.yahoo.com/v8/finance/chart/${symbol}?range=1d&interval=1d`;
      const data = await fetchJson(url, timeoutMs, { 'User-Agent': BROWSER_UA }) as {
        chart?: { error?: unknown; result?: Array<{ meta?: Record<string, unknown> }> };
      };
      const meta = data.chart?.result?.[0]?.meta;
      if (data.chart?.error || !meta) continue;
      const rate = Number(meta.regularMarketPrice);
      if (!Number.isFinite(rate) || rate <= 0) continue;
      const prev = Number(meta.chartPreviousClose ?? meta.previousClose ?? NaN);
      const at = Number(meta.regularMarketTime) * 1_000;
      return {
        rate,
        asOf: quoteTimeOf(meta),
        at: Number.isFinite(at) && at > 0 ? at : null,
        previousClose: Number.isFinite(prev) && prev > 0 ? prev : null,
        session: marketSession(meta),
      };
    } catch {
    }
  }
  return null;
}

export type DollarRates = Map<string, Promise<ForexQuote | null>>;

export async function liveRate(base: string, target: string, timeoutMs: number, dollars: DollarRates = new Map()): Promise<ForexQuote | null> {
  const perDollar = (code: string): Promise<ForexQuote | null> => {
    const held = dollars.get(code);
    if (held) return held;
    const asked = yahooQuote('USD', code, timeoutMs);
    dollars.set(code, asked);
    return asked;
  };
  if (base === 'USD') return perDollar(target);
  const [from, to] = await Promise.all([perDollar(base), target === 'USD' ? null : perDollar(target)]);
  if (!from || (target !== 'USD' && !to)) return yahooQuote(base, target, timeoutMs);
  const older = to && (to.at ?? 0) < (from.at ?? 0) ? to : from;
  const before = to ? to.previousClose : 1;
  return {
    rate: (to?.rate ?? 1) / from.rate,
    asOf: older.asOf, at: older.at, session: older.session,
    previousClose: from.previousClose && before ? before / from.previousClose : null,
  };
}

function turnedOver(read: HistoryData): HistoryData {
  const over = (rate: number | null | undefined): number | null => (rate ? 1 / rate : null);
  return {
    ...read,
    bars: read.bars.filter((bar) => bar.close > 0).map((bar) => ({ ...bar, close: 1 / bar.close, open: over(bar.open), high: over(bar.low), low: over(bar.high) })),
    ...(read.whole ? { whole: turnedOver(read.whole) } : {}),
  };
}

function daysBetween(from: HistoryData, to: HistoryData): HistoryData {
  const perDollar = new Map(from.bars.map((bar) => [bar.date, bar]));
  const bars = to.bars.flatMap((bar): HistoryBar[] => {
    const other = perDollar.get(bar.date);
    return other ? [{ date: bar.date, close: bar.close / other.close, volume: null, high: null, low: null }] : [];
  });
  return {
    meta: to.meta, bars, intradayLast: to.intradayLast && from.intradayLast,
    ...(from.whole && to.whole ? { whole: daysBetween(from.whole, to.whole) } : {}),
  };
}

export async function rateHistory(
  base: string, target: string, req: HistoryRequest, timeoutMs: number, nowSec: number, wideFrom?: string,
): Promise<HistoryData | typeof HISTORY_NOT_FOUND | null> {
  const days = (from: string, to: string) => fetchHistory(`${from}${to}=X`, req, timeoutMs, nowSec, wideFrom);
  if (base === 'USD') return days(base, target);
  if (target === 'USD') {
    const read = await days('USD', base);
    return read && read !== HISTORY_NOT_FOUND ? turnedOver(read) : read;
  }
  const [from, to] = await Promise.all([days('USD', base), days('USD', target)]);
  if (from === HISTORY_NOT_FOUND || to === HISTORY_NOT_FOUND) return HISTORY_NOT_FOUND;
  return from && to && daysBetween(from, to);
}

export async function dailyRate(base: string, target: string, timeoutMs: number): Promise<ForexQuote> {
  let data: { result?: string; 'error-type'?: string; rates?: Record<string, number>; time_last_update_utc?: string };
  try {
    data = await fetchJson(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`, timeoutMs) as typeof data;
  } catch (err) {
    throw new Error(`forex source unavailable: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (data.result === 'error') throw new Error(`forex: unknown currency ${base} (${data['error-type'] ?? 'error'})`);
  const rate = data.rates?.[target];
  if (typeof rate !== 'number') throw new Error(`forex: unknown currency ${target}`);
  const at = Date.parse(data.time_last_update_utc ?? '');
  return { rate, asOf: formatUtcStamp(data.time_last_update_utc ?? ''), at: Number.isFinite(at) ? at : null, previousClose: null, session: '', daily: true };
}
