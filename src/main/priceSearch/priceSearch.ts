import { foldText, measureOf, unitPriceOf, type MeasureUnit } from './measure';
import { costco, daybuy, momo, pchome, ruten } from './stores/api';
import { cosmed, hola, poya, senao, trplus, wanjiafu, watsons } from './stores/chains';
import { FEEBEE_ID, FEEBEE_NAME, rakuten, searchFeebee, yahoo } from './stores/pages';
import {
  StoreReadError, type PriceOffer, type StoreFetch, type StoreOffer, type StoreReader, type StoreRequest, type StoreResponse,
  type StoreResult, type StoreStatus,
} from './types';

export const STORE_TIMEOUT_MS = 6_000;
const PER_STORE_MAX = 30;
export const PRICE_LIMIT_DEFAULT = 20;
export const PRICE_LIMIT_MAX = 60;
const MIN_TITLE_SCORE = 0.5;

export const STORE_READERS: readonly StoreReader[] = [pchome, momo, yahoo, ruten, rakuten, costco, daybuy, wanjiafu, watsons, cosmed, poya, senao, trplus, hola];
export const PRICE_STORE_IDS: readonly string[] = [...STORE_READERS.map((reader) => reader.id), FEEBEE_ID];

export type PriceSort = 'price' | 'unit' | 'relevance';

export interface PriceSearchInput {
  query: string;
  stores?: readonly string[];
  exclude?: readonly string[];
  minPrice?: number;
  maxPrice?: number;
  sort?: PriceSort;
  limit?: number;
}

export interface PriceSearchDeps {
  fetch: (url: string, request: StoreRequest | undefined, signal: AbortSignal) => Promise<StoreResponse>;
  now: () => Date;
  log: (line: string) => void;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface PriceStats {
  count: number;
  lowest: number;
  highest: number;
  average: number;
  median: number;
}

export interface PriceBand {
  from: number;
  to: number;
  count: number;
}

export interface UnitStats extends PriceStats {
  per: MeasureUnit;
}

export interface PriceSearchResult {
  query: string;
  checkedAt: Date;
  stats: PriceStats | null;
  unitStats: UnitStats | null;
  stores: StoreResult[];
  offers: PriceOffer[];
  matched: number;
  matching: 'matched' | 'unmatched';
  respelt: boolean;
  suggestion: string | null;
  bands: PriceBand[];
}

interface Candidate extends PriceOffer {
  storeId: string;
  rank: number;
  score: number;
  respelt: boolean;
  fix?: { from: string; to: string };
}

function median(sorted: readonly number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function statsOf(prices: readonly number[]): PriceStats | null {
  if (!prices.length) return null;
  const sorted = [...prices].sort((a, b) => a - b);
  return {
    count: sorted.length,
    lowest: sorted[0],
    highest: sorted[sorted.length - 1],
    average: round2(sorted.reduce((sum, price) => sum + price, 0) / sorted.length),
    median: round2(median(sorted)),
  };
}

export function priceBands(prices: readonly number[]): PriceBand[] {
  const counts = new Map<number, number>();
  for (const price of prices) {
    if (!(price > 0)) continue;
    const floor = bandFloor(price);
    counts.set(floor, (counts.get(floor) ?? 0) + 1);
  }
  if (counts.size < 2) return [];
  return [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([from, count]) => ({ from, to: bandCeiling(from), count }));
}

function bandFloor(price: number): number {
  const decade = 10 ** Math.floor(Math.log10(price));
  const lead = price / decade;
  return (lead >= 5 ? 5 : lead >= 2 ? 2 : 1) * decade;
}

function bandCeiling(from: number): number {
  const decade = 10 ** Math.floor(Math.log10(from));
  const lead = Math.round(from / decade);
  return (lead === 1 ? 2 : lead === 2 ? 5 : 10) * decade;
}

function pricesByUnit(offers: readonly PriceOffer[]): [MeasureUnit, number[]][] {
  const byUnit = new Map<MeasureUnit, number[]>();
  for (const offer of offers) {
    if (offer.unit === undefined || offer.unitPrice === undefined) continue;
    const unit = offer.unit as MeasureUnit;
    byUnit.set(unit, [...(byUnit.get(unit) ?? []), offer.unitPrice]);
  }
  return [...byUnit.entries()].sort((a, b) => b[1].length - a[1].length);
}

function unitStatsOf(offers: readonly PriceOffer[]): UnitStats | null {
  const [per, prices] = pricesByUnit(offers)[0] ?? [];
  const stats = per && prices && prices.length >= 2 ? statsOf(prices) : null;
  return stats && per ? { per, ...stats } : null;
}

export function queryWords(query: string): string[] {
  return [...new Set(foldText(query).split(/[\s,，、]+/).filter(Boolean))];
}

function compact(text: string): string {
  return foldText(text).replace(/\s+/g, '');
}

export const RESPELT_HINT = 'one character differently';

const PAIR_SHARE = 0.6;
const TYPO_PAIR_SHARE = 0.5;
const CJK_RUN = /^[㐀-鿿]{4,}$/;

function titleHolds(title: string, word: string): 'held' | 'respelt' | null {
  if (title.includes(word)) return 'held';
  if (!CJK_RUN.test(word)) return null;
  const pairs = Array.from({ length: word.length - 1 }, (_, index) => word.slice(index, index + 2));
  const share = pairs.filter((pair) => title.includes(pair)).length / pairs.length;
  if (share >= PAIR_SHARE) return 'held';
  const missing = [...word].filter((char) => !title.includes(char)).length;
  return missing <= 1 && share >= TYPO_PAIR_SHARE ? 'respelt' : null;
}

const CJK_CHAR = /^[㐀-鿿]$/;

function wordAsSpelt(title: string, word: string): string | null {
  const at = [...word].findIndex((char) => !title.includes(char));
  if (at < 0) return null;
  const before = word[at - 1];
  const after = word[at + 1];
  const place = before && title.includes(before) ? title.indexOf(before) + 1
    : after && title.indexOf(after) > 0 ? title.indexOf(after) - 1 : -1;
  const written = place >= 0 ? title[place] : undefined;
  return written && CJK_CHAR.test(written) ? `${word.slice(0, at)}${written}${word.slice(at + 1)}` : null;
}

const SPELLING_AGREEMENT = 0.6;

function suggestedQuery(query: string, kept: readonly Candidate[]): string | null {
  const fixes = kept.flatMap((offer) => (offer.fix ? [offer.fix] : []));
  if (!kept.length || fixes.length * 2 < kept.length) return null;
  const votes = new Map<string, { from: string; to: string; count: number }>();
  for (const fix of fixes) {
    const key = `${fix.from}→${fix.to}`;
    votes.set(key, { ...fix, count: (votes.get(key)?.count ?? 0) + 1 });
  }
  const [best] = [...votes.values()].sort((a, b) => b.count - a.count);
  if (!best || best.count < fixes.length * SPELLING_AGREEMENT) return null;
  const at = foldText(query).indexOf(best.from);
  return at < 0 ? null : `${query.slice(0, at)}${best.to}${query.slice(at + best.from.length)}`;
}

function withMeasure(offer: StoreOffer): Pick<PriceOffer, 'unit' | 'unitPrice'> {
  const measure = measureOf(offer.title);
  return measure ? { unit: measure.unit, unitPrice: unitPriceOf(offer.price, measure) } : {};
}

function failureOf(err: unknown, timedOut: boolean): { status: StoreStatus; detail: string } {
  if (timedOut) return { status: 'timeout', detail: 'no answer in time' };
  if (err instanceof StoreReadError) return { status: err.kind, detail: err.message };
  return { status: 'down', detail: err instanceof Error ? err.message : String(err) };
}

interface SourceRead {
  result: StoreResult;
  offers: Array<StoreOffer & { store: string; via?: string }>;
}

async function readSource(
  id: string,
  name: string,
  read: (fetch: StoreFetch) => Promise<Array<StoreOffer & { store: string; via?: string }>>,
  deps: PriceSearchDeps,
): Promise<SourceRead> {
  const started = Date.now();
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(new Error('store timed out')); }, deps.timeoutMs ?? STORE_TIMEOUT_MS);
  const onStop = (): void => controller.abort(deps.signal?.reason);
  deps.signal?.addEventListener('abort', onStop, { once: true });
  const base = { id, store: name, count: 0 };
  try {
    const offers = (await read((url, request) => deps.fetch(url, request, controller.signal))).slice(0, PER_STORE_MAX);
    return { result: { ...base, status: offers.length ? 'ok' : 'empty', ms: Date.now() - started }, offers };
  } catch (err) {
    if (deps.signal?.aborted) throw deps.signal.reason instanceof Error ? deps.signal.reason : new Error('Price search stopped');
    const { status, detail } = failureOf(err, timedOut);
    deps.log(`🛒 [Price] ${name}: ${status} (${detail})`);
    return { result: { ...base, status, detail, ms: Date.now() - started }, offers: [] };
  } finally {
    clearTimeout(timer);
    deps.signal?.removeEventListener('abort', onStop);
  }
}

function sorted(candidates: Candidate[], sort: PriceSort): Candidate[] {
  const buyable = (offer: Candidate): number => (offer.inStock === false ? 1 : 0);
  if (sort === 'relevance') return [...candidates].sort((a, b) => buyable(a) - buyable(b) || b.score - a.score || a.rank - b.rank || a.price - b.price);
  if (sort === 'unit') {
    const units = pricesByUnit(candidates).map(([per]) => per);
    const group = (offer: Candidate): number => (offer.unit === undefined ? units.length : units.indexOf(offer.unit as MeasureUnit));
    const unit = (offer: Candidate): number => offer.unitPrice ?? Number.POSITIVE_INFINITY;
    return [...candidates].sort((a, b) => buyable(a) - buyable(b) || group(a) - group(b) || unit(a) - unit(b) || a.price - b.price);
  }
  return [...candidates].sort((a, b) => buyable(a) - buyable(b) || a.price - b.price || b.score - a.score || a.rank - b.rank);
}

function publicOffer({ storeId: _storeId, rank: _rank, score: _score, respelt: _respelt, fix: _fix, ...offer }: Candidate): PriceOffer {
  return offer;
}

export async function searchPrices(input: PriceSearchInput, deps: PriceSearchDeps): Promise<PriceSearchResult> {
  const query = input.query.trim();
  const wanted = new Set((input.stores ?? []).map((id) => id.trim().toLowerCase()).filter(Boolean));
  const asked = (id: string): boolean => wanted.size === 0 || wanted.has(id);
  const reads = await Promise.all([
    ...STORE_READERS.filter((reader) => asked(reader.id)).map((reader) => readSource(
      reader.id, reader.name,
      async (fetch) => (await reader.search(query, fetch)).map((offer) => ({ ...offer, store: reader.name })),
      deps,
    )),
    ...(asked(FEEBEE_ID)
      ? [readSource(FEEBEE_ID, FEEBEE_NAME, async (fetch) => (await searchFeebee(query, fetch)).map((offer) => ({ ...offer, via: FEEBEE_NAME })), deps)]
      : []),
  ]);

  const words = queryWords(query);
  const names = words.filter((word) => !/^\d/.test(word));
  const excluded = (input.exclude ?? []).map(compact).filter(Boolean);
  const seen = new Set<string>();
  const candidates: Candidate[] = [];
  for (const { result, offers } of reads) {
    offers.forEach((offer, rank) => {
      const title = compact(offer.title);
      if (seen.has(offer.url) || excluded.some((word) => title.includes(word))) return;
      if (input.minPrice !== undefined && offer.price < input.minPrice) return;
      if (input.maxPrice !== undefined && offer.price > input.maxPrice) return;
      seen.add(offer.url);
      const held = words.map((word) => titleHolds(title, word));
      const score = !words.length ? 1 : names.length && !names.some((word) => held[words.indexOf(word)]) ? 0
        : held.filter(Boolean).length / words.length;
      const from = words[held.indexOf('respelt')];
      const to = from ? wordAsSpelt(title, from) : null;
      candidates.push({ ...offer, ...withMeasure(offer), storeId: result.id, rank, score, respelt: held.includes('respelt'), ...(from && to ? { fix: { from, to } } : {}) });
    });
  }

  const near = candidates.filter((offer) => offer.score >= MIN_TITLE_SCORE);
  const matching = near.length ? 'matched' : 'unmatched';
  const kept = near.length ? near : candidates;

  const stores = reads.map(({ result, offers }) => {
    const own = kept.filter((offer) => offer.storeId === result.id);
    const buyable = own.filter((offer) => offer.inStock !== false);
    return {
      ...result,
      status: result.status === 'ok' && own.length === 0 ? 'empty' as const : result.status,
      found: offers.length,
      count: own.length,
      ...(buyable.length ? { lowest: Math.min(...buyable.map((offer) => offer.price)) } : {}),
    };
  });
  const buyable = kept.filter((offer) => offer.inStock !== false);
  const limit = Math.min(PRICE_LIMIT_MAX, Math.max(1, Math.floor(input.limit ?? PRICE_LIMIT_DEFAULT)));
  deps.log(`🛒 [Price] "${query}": ${kept.length} offer(s) from ${stores.filter((store) => store.count > 0).length} source(s); ${stores.map((store) => `${store.id} ${store.status}${store.count ? ` ${store.count}` : ''}`).join(', ')}`);
  return {
    query,
    checkedAt: deps.now(),
    stats: statsOf(buyable.map((offer) => offer.price)),
    unitStats: unitStatsOf(buyable),
    stores,
    offers: sorted(kept, input.sort ?? 'price').slice(0, limit).map(publicOffer),
    matched: kept.length,
    matching,
    respelt: kept.length > 0 && kept.filter((offer) => offer.respelt).length * 2 >= kept.length,
    suggestion: suggestedQuery(query, kept),
    bands: priceBands(buyable.map((offer) => offer.price)),
  };
}
