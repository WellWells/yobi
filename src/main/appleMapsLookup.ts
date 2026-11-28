/**
 * An Apple Maps link resolved once: its listing and the same place on Google Maps (or none).
 * A match is kept like the place cache (`PLACE_CACHE_TTL_MS`, `PLACE_CACHE_MAX`) so pasting the
 * link again, or asking about it, does not search Google Maps again; the reviews themselves stay
 * in the place cache under the Google place.
 */
import { fetchApplePlace, type ApplePlace } from './appleMaps';
import { findGooglePlace, type GoogleMatch } from './mapGoogleMatch';
import { PLACE_CACHE_MAX, PLACE_CACHE_TTL_MS } from './mapPlaceCache';

export interface AppleLookup {
  apple: ApplePlace;
  google: GoogleMatch | null;
  fetchedAt: number;
}

const lookups = new Map<string, AppleLookup>();
const inFlight = new Map<string, Promise<AppleLookup>>();

function remember(key: string, lookup: AppleLookup): void {
  lookups.delete(key);
  lookups.set(key, lookup);
  while (lookups.size > PLACE_CACHE_MAX) {
    const oldest = lookups.keys().next().value;
    if (oldest === undefined) break;
    lookups.delete(oldest);
  }
}

async function lookUp(url: string, hl: string, onLog?: (message: string) => void): Promise<AppleLookup> {
  const apple = await fetchApplePlace(url, hl);
  onLog?.(`Apple Maps: "${apple.name || apple.address}" — looking it up on Google Maps`);
  const google = await findGooglePlace(apple, onLog);
  return { apple, google, fetchedAt: Date.now() };
}

/** The listing behind an Apple Maps link and its Google Maps place, from memory when still fresh. */
export async function lookUpApplePlace(url: string, hl: string, onLog?: (message: string) => void): Promise<AppleLookup> {
  const key = `${url.trim()}|${hl}`;
  const known = lookups.get(key);
  if (known && Date.now() - known.fetchedAt <= PLACE_CACHE_TTL_MS) {
    remember(key, known);
    return known;
  }
  const pending = inFlight.get(key);
  if (pending) return pending;
  // No match may be a search that timed out, so only a match is kept: the next paste searches again.
  const fetching = lookUp(url, hl, onLog)
    .then((lookup) => {
      if (lookup.google) remember(key, lookup);
      return lookup;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, fetching);
  return fetching;
}
