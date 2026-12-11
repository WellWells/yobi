import { isAllowedMapsHost } from '../mapReviews';
import { parseGoogleJson } from './googleJson';

export interface MapsAnswer {
  status: number;
  text: string;
  finalUrl: string;
}

export type MapsFetch = (url: string, signal?: AbortSignal) => Promise<MapsAnswer>;

export const GOOGLE_ORIGIN = 'https://www.google.com';

export const UNREADABLE = 'Google Maps answered in a form Yobi could not read (the site may have changed). Say it could not be read; do not say there is nothing there.';

function isPassingRefusal(status: number): boolean {
  return status === 400 || status >= 500;
}

export async function readMapsPage(fetch: MapsFetch, url: string, signal?: AbortSignal): Promise<MapsAnswer> {
  if (!isAllowedMapsHost(new URL(url).hostname)) throw new Error(`Not a Google Maps link: ${url}`);
  let answer = await fetch(url, signal);
  if (isPassingRefusal(answer.status)) {
    signal?.throwIfAborted();
    answer = await fetch(url, signal);
  }
  if (answer.status === 429 || new URL(answer.finalUrl).pathname.startsWith('/sorry')) {
    throw new Error('Google is asking this network for a human check and refused the request. Try again later; another Maps call now will be refused too.');
  }
  if (answer.status !== 200) throw new Error(`Google Maps returned HTTP ${answer.status}.`);
  return answer;
}

async function readArray(fetch: MapsFetch, url: string, signal?: AbortSignal): Promise<unknown[] | null> {
  const parsed = parseGoogleJson((await readMapsPage(fetch, url, signal)).text);
  return Array.isArray(parsed) ? parsed : null;
}

export async function readMapsJson(fetch: MapsFetch, url: string, signal?: AbortSignal): Promise<unknown[]> {
  const parsed = await readArray(fetch, url, signal);
  if (!parsed) throw new Error(UNREADABLE);
  return parsed;
}

export function preloadedUrl(html: string, kind: 'place' | 'directions'): string | null {
  const match = new RegExp(`/maps/preview/${kind}\\?[^"'\\s<>\\\\]+`).exec(html);
  return match ? `${GOOGLE_ORIGIN}${match[0].replace(/&amp;/g, '&')}` : null;
}

const PAGE_LOADS_MAX = 3;

export async function readPreloaded(
  fetch: MapsFetch,
  pageUrl: string,
  kind: 'place' | 'directions',
  signal?: AbortSignal,
): Promise<unknown[]> {
  for (let load = 0; load < PAGE_LOADS_MAX; load++) {
    const url = preloadedUrl((await readMapsPage(fetch, pageUrl, signal)).text, kind);
    const root = url ? await readArray(fetch, url, signal) : null;
    if (root) return root;
    signal?.throwIfAborted();
  }
  throw new Error(UNREADABLE);
}
