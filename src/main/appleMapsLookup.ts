import { fetchApplePlace, type ApplePlace } from './appleMaps';
import { findGooglePlace, type GoogleMatch } from './mapGoogleMatch';
import { PLACE_CACHE_MAX, PLACE_CACHE_TTL_MS } from './mapPlaceCache';
import { SharedWork } from './sharedWork';

export interface AppleLookup {
  apple: ApplePlace;
  google: GoogleMatch | null;
  fetchedAt: number;
}

const lookups = new Map<string, AppleLookup>();
const searching = new SharedWork<AppleLookup>();

function remember(key: string, lookup: AppleLookup): void {
  lookups.delete(key);
  lookups.set(key, lookup);
  while (lookups.size > PLACE_CACHE_MAX) {
    const oldest = lookups.keys().next().value;
    if (oldest === undefined) break;
    lookups.delete(oldest);
  }
}

async function lookUp(url: string, hl: string, onLog?: (message: string) => void, signal?: AbortSignal): Promise<AppleLookup> {
  const apple = await fetchApplePlace(url, hl, signal);
  onLog?.(`Apple Maps: "${apple.name || apple.address}" — looking it up on Google Maps`);
  const google = await findGooglePlace(apple, onLog, signal);
  return { apple, google, fetchedAt: Date.now() };
}

export async function lookUpApplePlace(
  url: string,
  hl: string,
  onLog?: (message: string) => void,
  signal?: AbortSignal,
): Promise<AppleLookup> {
  const key = `${url.trim()}|${hl}`;
  const known = lookups.get(key);
  if (known && Date.now() - known.fetchedAt <= PLACE_CACHE_TTL_MS) {
    remember(key, known);
    return known;
  }
  const lookup = await searching.run(key, (shared) => lookUp(url, hl, onLog, shared), signal);
  if (lookup.google) remember(key, lookup);
  return lookup;
}
