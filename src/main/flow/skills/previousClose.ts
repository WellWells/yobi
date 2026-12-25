import { parseNumberField } from './numberField';
import { exchangeDateOf, type YahooMeta } from './quoteTime';

const SAME_CLOSE = 0.0005;

export function isSameClose(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.abs(b) * SAME_CLOSE;
}

export function changedFrom(meta: YahooMeta): number | null {
  const price = parseNumberField(meta.regularMarketPrice);
  const percent = parseNumberField(meta.regularMarketChangePercent);
  if (price === null || percent === null || percent <= -100) return null;
  const rough = price / (1 + percent / 100);
  const [full, change] = [parseNumberField(meta.fulldayPrice), parseNumberField(meta.fulldayChange)];
  const exact = full === null || change === null ? null : full - change;
  return Number((exact !== null && isSameClose(exact, rough) ? exact : rough).toFixed(6));
}

export function previousCloseOf(meta: YahooMeta): number | null {
  const given = parseNumberField(meta.chartPreviousClose ?? meta.previousClose);
  const from = changedFrom(meta);
  if (from === null || (given !== null && isSameClose(given, from))) return given;
  const hint = parseNumberField(meta.priceHint);
  return hint === null || hint < 0 ? from : Number(from.toFixed(Math.min(6, Math.round(hint))));
}

export interface CorporateEvents {
  dividends?: Record<string, { amount?: unknown; date?: unknown }>;
  splits?: Record<string, { date?: unknown }>;
}

export function previousPrices(meta: YahooMeta, events: CorporateEvents | undefined): { previousClose: number | null; reference?: number } {
  const previousClose = previousCloseOf(meta);
  const traded = parseNumberField(meta.regularMarketTime);
  const today = (one: { date?: unknown }): boolean => {
    const at = parseNumberField(one.date);
    return at !== null && traded !== null && exchangeDateOf(meta, at) === exchangeDateOf(meta, traded);
  };
  const paid = Object.values(events?.dividends ?? {}).filter(today);
  if (previousClose === null || (paid.length === 0 && !Object.values(events?.splits ?? {}).some(today))) return { previousClose };
  const cash = paid.reduce((sum, one) => sum + (parseNumberField(one.amount) ?? 0), 0);
  const given = parseNumberField(meta.chartPreviousClose ?? meta.previousClose);
  const isClose = given !== null && cash > 0 && !isSameClose(given, previousClose) && isSameClose(given, previousClose + cash);
  return { previousClose: isClose ? given : null, reference: previousClose };
}
