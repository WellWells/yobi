import { fetchPlaceReviews, resolvePlace } from './mapReviews';
import type { MapReview, PlaceRef } from './mapReviews';
import { fetchPlacePage } from './mapPlaceStats';
import type { PlacePage, PlaceStats } from './mapPlaceStats';
import type { PlaceFacts } from './mapPlaceFacts';
import { SharedWork } from './sharedWork';

export const PLACE_CACHE_TTL_MS = 6 * 60 * 60_000;
export const PLACE_CACHE_MAX = 20;
export const PLACE_LINKS_MAX = 100;

const SAMPLE = { sort: 'mixed', count: 100 } as const;

export interface PlaceData {
  placeId: string;
  place: string;
  placeUrl: string;
  reviews: MapReview[];
  stats: PlaceStats | null;
  photos: string[];
  facts?: PlaceFacts | null;
  fetchedAt: number;
}

const NO_PAGE: PlacePage = { stats: null, photos: [] };

export interface LoadPlaceOptions {
  hl: string;
  onLog?: (message: string) => void;
  signal?: AbortSignal;
}

interface Entry {
  data: PlaceData;
  statsRetried: boolean;
}

const entries = new Map<string, Entry>();
const aliases = new Map<string, string>();
const resolving = new SharedWork<PlaceRef>();
const fetching = new SharedWork<PlaceData>();
const retrying = new SharedWork<void>();

function isFresh(entry: Entry): boolean {
  return Date.now() - entry.data.fetchedAt <= PLACE_CACHE_TTL_MS;
}

function store(key: string, data: PlaceData): void {
  entries.delete(key);
  entries.set(key, { data, statsRetried: false });
  while (entries.size > PLACE_CACHE_MAX) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
    for (const [alias, target] of aliases) {
      if (target === oldest) aliases.delete(alias);
    }
  }
}

function rememberLink(aliasKey: string, key: string): void {
  aliases.set(aliasKey, key);
  while (aliases.size > PLACE_LINKS_MAX) {
    const oldest = aliases.keys().next().value;
    if (oldest === undefined) break;
    aliases.delete(oldest);
  }
}

async function readPage(placeUrl: string, placeId: string, { onLog, signal }: LoadPlaceOptions): Promise<PlacePage> {
  const page = await fetchPlacePage(placeUrl, { placeId, onLog, signal }).catch(() => NO_PAGE);
  signal?.throwIfAborted();
  return page;
}

async function retryStats(entry: Entry, opts: LoadPlaceOptions): Promise<void> {
  const page = await readPage(entry.data.placeUrl, entry.data.placeId, opts);
  entry.statsRetried = true;
  if (!page.stats) return;
  entry.data = {
    ...entry.data,
    stats: page.stats,
    photos: entry.data.photos.length > 0 ? entry.data.photos : page.photos,
    facts: entry.data.facts ?? page.facts ?? null,
  };
}

async function hit(key: string, entry: Entry, opts: LoadPlaceOptions): Promise<PlaceData> {
  entries.delete(key);
  entries.set(key, entry);
  const minutes = Math.round((Date.now() - entry.data.fetchedAt) / 60_000);
  opts.onLog?.(`using the cached reviews of "${entry.data.place || entry.data.placeId}" (fetched ${minutes} min ago)`);
  if (!entry.data.stats && !entry.statsRetried) {
    await retrying.run(key, (signal) => retryStats(entry, { ...opts, signal }), opts.signal);
  }
  return entry.data;
}

async function fetchPlace(ref: PlaceRef, key: string, opts: LoadPlaceOptions): Promise<PlaceData> {
  const result = await fetchPlaceReviews(ref, { ...SAMPLE, hl: opts.hl, onLog: opts.onLog, signal: opts.signal });
  const page = result.reviews.length > 0 ? await readPage(result.placeUrl, ref.placeId, opts) : NO_PAGE;
  const data: PlaceData = {
    placeId: ref.placeId,
    place: result.place || (page.name ?? ''),
    placeUrl: result.placeUrl,
    reviews: result.reviews,
    stats: page.stats,
    photos: page.photos,
    facts: page.facts ?? null,
    fetchedAt: Date.now(),
  };
  if (data.reviews.length > 0) store(key, data);
  return data;
}

export async function loadPlaceData(url: string, opts: LoadPlaceOptions): Promise<PlaceData> {
  const aliasKey = `${url.trim()}|${opts.hl}`;
  const aliased = aliases.get(aliasKey);
  const aliasedEntry = aliased ? entries.get(aliased) : undefined;
  if (aliased && aliasedEntry && isFresh(aliasedEntry)) return hit(aliased, aliasedEntry, opts);

  const ref = await resolving.run(url.trim(), (signal) => resolvePlace(url, opts.onLog, signal), opts.signal);
  const key = `${ref.placeId}|${opts.hl}`;
  const entry = entries.get(key);
  if (entry && isFresh(entry)) {
    rememberLink(aliasKey, key);
    return hit(key, entry, opts);
  }

  const data = await fetching.run(key, (signal) => fetchPlace(ref, key, { ...opts, signal }), opts.signal);
  if (data.reviews.length > 0) rememberLink(aliasKey, key);
  return data;
}
