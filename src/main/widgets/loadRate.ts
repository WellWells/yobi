import type { RateItem, RateQuery, RateWidget } from '../../shared/widgets/rate';
import { dailyRate, liveRate, type DollarRates } from '../flow/skills/forexRate';

const READ_TIMEOUT_MS = 15_000;

export async function loadRate({ p }: RateQuery): Promise<RateWidget> {
  const dollars: DollarRates = new Map();
  const read = await Promise.allSettled(p.map(async ([b, q]): Promise<RateItem> => {
    const quote = await liveRate(b, q, READ_TIMEOUT_MS, dollars) ?? await dailyRate(b, q, READ_TIMEOUT_MS);
    if (quote.at === null) throw new Error(`${b}/${q}: no quote time`);
    return { b, q, x: Number(quote.rate.toPrecision(10)), t: quote.at, ...(quote.daily ? { s: 'daily' as const } : {}) };
  }));
  const w = read.flatMap((one) => (one.status === 'fulfilled' ? [one.value] : []));
  if (w.length === 0) throw (read[0] as PromiseRejectedResult).reason;
  return { k: 'rate', v: 1, r: Date.now(), w };
}
