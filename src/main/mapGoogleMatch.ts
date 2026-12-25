import type { ApplePlace, Coordinate } from './appleMaps';
import { readHiddenMapsPage } from './mapsHiddenPage';

export const MATCH_RADIUS_M = 300;

const MAX_CANDIDATES = 20;

export interface GoogleMatch {
  url: string;
  meters: number | null;
}

const PLACE_ID = /!1s0x[0-9a-f]+:0x[0-9a-f]+/i;
const PLACE_COORDINATE = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/;

export function googleSearchUrl(place: ApplePlace): string {
  const query = [place.name, place.address].filter(Boolean).join(' ');
  const centre = place.coordinate ? `/@${place.coordinate.lat},${place.coordinate.lng},17z` : '';
  return `https://www.google.com/maps/search/${encodeURIComponent(query)}${centre}?hl=en`;
}

export function placeCoordinate(url: string): Coordinate | null {
  const match = PLACE_COORDINATE.exec(url);
  return match ? { lat: Number(match[1]), lng: Number(match[2]) } : null;
}

export function distanceMeters(a: Coordinate, b: Coordinate): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function withoutQuery(url: string): string {
  const cut = url.search(/[?#]/);
  return cut < 0 ? url : url.slice(0, cut);
}

function isGooglePlaceUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return (host === 'google.com' || host.endsWith('.google.com')) && parsed.pathname.startsWith('/maps/place/') && PLACE_ID.test(url);
  } catch {
    return false;
  }
}

export function pickGooglePlace(landed: string, links: string[], target: Coordinate | null): GoogleMatch | null {
  const candidates = isGooglePlaceUrl(landed) ? [landed] : links.filter(isGooglePlaceUrl).slice(0, MAX_CANDIDATES);
  if (candidates.length === 0) return null;
  if (!target) return candidates.length === 1 ? { url: withoutQuery(candidates[0]), meters: null } : null;

  let best: GoogleMatch | null = null;
  for (const url of candidates) {
    const at = placeCoordinate(url);
    if (!at) {
      if (url === landed) return { url: withoutQuery(url), meters: null };
      continue;
    }
    const meters = Math.round(distanceMeters(target, at));
    if (meters <= MATCH_RADIUS_M && (!best || meters < (best.meters ?? Infinity))) best = { url: withoutQuery(url), meters };
  }
  return best;
}

export const SEARCH_RESULTS_SCRIPT = `(async () => {
  const deadline = Date.now() + 10000;
  const read = () => {
    if (location.pathname.indexOf('/maps/place/') === 0 && /!1s0x[0-9a-f]+:0x[0-9a-f]+/i.test(location.href)) {
      return { landed: location.href, links: [] };
    }
    const links = Array.prototype.slice.call(document.querySelectorAll('a[href*="/maps/place/"]'))
      .map((a) => a.href)
      .filter((href) => /!1s0x[0-9a-f]+:0x[0-9a-f]+/i.test(href));
    return links.length > 0 ? { landed: '', links: links.slice(0, ${MAX_CANDIDATES}) } : null;
  };
  while (Date.now() < deadline) {
    const found = read();
    if (found) return JSON.stringify(found);
    await new Promise((r) => setTimeout(r, 400));
  }
  return JSON.stringify({ landed: location.href, links: [] });
})()`;

export function parseSearchResults(raw: string | null): { landed: string; links: string[] } {
  try {
    const parsed = JSON.parse(raw ?? '') as { landed?: unknown; links?: unknown };
    return {
      landed: typeof parsed.landed === 'string' ? parsed.landed : '',
      links: Array.isArray(parsed.links) ? parsed.links.filter((l): l is string => typeof l === 'string') : [],
    };
  } catch {
    return { landed: '', links: [] };
  }
}

export async function findGooglePlace(
  place: ApplePlace,
  onLog?: (message: string) => void,
  signal?: AbortSignal,
): Promise<GoogleMatch | null> {
  const log = onLog ?? (() => {});
  const results = await readHiddenMapsPage(
    googleSearchUrl(place),
    { landed: '', links: [] },
    async (evaluate) => parseSearchResults(await evaluate(SEARCH_RESULTS_SCRIPT)),
    () => log('Apple Maps: gave up searching Google Maps (page never settled)'),
    signal,
  );
  signal?.throwIfAborted();
  const match = pickGooglePlace(results.landed, results.links, place.coordinate);
  if (match) {
    log(`Apple Maps: matched on Google Maps${match.meters === null ? '' : ` ${match.meters} m from the Apple pin`}`);
  } else {
    log(`Apple Maps: no Google Maps place within ${MATCH_RADIUS_M} m (${results.links.length} result(s) looked at)`);
  }
  return match;
}
