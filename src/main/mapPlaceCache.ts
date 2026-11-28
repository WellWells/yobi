import { fetchPlaceReviews, resolvePlace } from './mapReviews';
import type { MapReview, PlaceRef } from './mapReviews';
import { fetchPlacePage } from './mapPlaceStats';
import type { PlacePage, PlaceStats } from './mapPlaceStats';
import type { PlaceFacts } from './mapPlaceFacts';

export const PLACE_CACHE_TTL_MS = 6 * 60 * 60_000;
export const PLACE_CACHE_MAX = 20;

const SAMPLE = { sort: 'mixed', count: 100 } as const;

export interface PlaceData {
  placeId: string;
  place: string;
  placeUrl: string;
  reviews: MapReview[];
  stats: PlaceStats | null;
  /** The place's own photos, addresses without a size suffix (`placePhotoUrl` picks one). */
  photos: string[];
  /** Address, phone, website and opening hours from the place page; null or absent when unread. */
  facts?: PlaceFacts | null;
  fetchedAt: number;
}

const NO_PAGE: PlacePage = { stats: null, photos: [] };

export interface LoadPlaceOptions {
  hl: string;
  onLog?: (message: string) => void;
}

interface Entry {
  data: PlaceData;
  statsRetried: boolean;
}

const entries = new Map<string, Entry>();
const aliases = new Map<string, string>();
const inFlight = new Map<string, Promise<PlaceData>>();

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

async function hit(key: string, entry: Entry, opts: LoadPlaceOptions): Promise<PlaceData> {
  entries.delete(key);
  entries.set(key, entry);
  const minutes = Math.round((Date.now() - entry.data.fetchedAt) / 60_000);
  opts.onLog?.(`using the cached reviews of "${entry.data.place || entry.data.placeId}" (fetched ${minutes} min ago)`);
  if (entry.data.stats || entry.statsRetried) return entry.data;

  entry.statsRetried = true;
  const page = await fetchPlacePage(entry.data.placeUrl, { onLog: opts.onLog }).catch(() => NO_PAGE);
  if (page.stats) {
    entry.data = {
      ...entry.data,
      stats: page.stats,
      photos: entry.data.photos.length > 0 ? entry.data.photos : page.photos,
      facts: entry.data.facts ?? page.facts ?? null,
    };
  }
  return entry.data;
}

async function fetchPlace(ref: PlaceRef, key: string, opts: LoadPlaceOptions): Promise<PlaceData> {
  const result = await fetchPlaceReviews(ref, { ...SAMPLE, hl: opts.hl, onLog: opts.onLog });
  const page = result.reviews.length > 0
    ? await fetchPlacePage(result.placeUrl, { onLog: opts.onLog }).catch(() => NO_PAGE)
    : NO_PAGE;
  const data: PlaceData = {
    placeId: ref.placeId,
    place: result.place,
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

/** The review sample and overall stats of the place behind `url`, from memory when still fresh. */
export async function loadPlaceData(url: string, opts: LoadPlaceOptions): Promise<PlaceData> {
  const aliasKey = `${url.trim()}|${opts.hl}`;
  const aliased = aliases.get(aliasKey);
  const aliasedEntry = aliased ? entries.get(aliased) : undefined;
  if (aliased && aliasedEntry && isFresh(aliasedEntry)) return hit(aliased, aliasedEntry, opts);

  const ref = await resolvePlace(url, opts.onLog);
  const key = `${ref.placeId}|${opts.hl}`;
  aliases.set(aliasKey, key);
  const entry = entries.get(key);
  if (entry && isFresh(entry)) return hit(key, entry, opts);

  const pending = inFlight.get(key);
  if (pending) return pending;
  const fetching = fetchPlace(ref, key, opts).finally(() => inFlight.delete(key));
  inFlight.set(key, fetching);
  return fetching;
}
