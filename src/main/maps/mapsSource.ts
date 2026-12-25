import { isAllowedMapsHost } from '../mapReviews';
import { aboutPlace, type MapsAnswer, type PageQuestion } from '../mapsPageAnswer';
import { parseGoogleJson } from './googleJson';

export type { MapsAnswer } from '../mapsPageAnswer';

export type MapsFetch = (url: string, signal?: AbortSignal) => Promise<MapsAnswer>;

export type PageAnswerFetch = (pageUrl: string, question: PageQuestion, signal?: AbortSignal) => Promise<MapsAnswer | null>;

export const GOOGLE_ORIGIN = 'https://www.google.com';

export const UNREADABLE = 'Google Maps answered in a form Yobi could not read (the site may have changed). Say it could not be read; do not say there is nothing there.';

function isPassingRefusal(status: number): boolean {
  return status === 400 || status >= 500;
}

function throwIfRefused({ status, finalUrl }: MapsAnswer): void {
  if (status !== 429 && !new URL(finalUrl).pathname.startsWith('/sorry')) return;
  throw new Error('Google is asking this network for a human check and refused the request. Try again later; another Maps call now will be refused too.');
}

export async function readMapsPage(fetch: MapsFetch, url: string, signal?: AbortSignal): Promise<MapsAnswer> {
  if (!isAllowedMapsHost(new URL(url).hostname)) throw new Error(`Not a Google Maps link: ${url}`);
  let answer = await fetch(url, signal);
  if (isPassingRefusal(answer.status)) {
    signal?.throwIfAborted();
    answer = await fetch(url, signal);
  }
  throwIfRefused(answer);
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

export async function readPageAnswer(
  pageAnswer: PageAnswerFetch,
  pageUrl: string,
  question: PageQuestion,
  signal?: AbortSignal,
): Promise<unknown[]> {
  signal?.throwIfAborted();
  const answer = await pageAnswer(pageUrl, question, signal);
  signal?.throwIfAborted();
  if (!answer) throw new Error(UNREADABLE);
  throwIfRefused(answer);
  const parsed = answer.status === 200 ? parseGoogleJson(answer.text) : null;
  if (!Array.isArray(parsed)) throw new Error(UNREADABLE);
  return parsed;
}

function preloadedUrl(html: string): string | null {
  const match = /\/maps\/preview\/place\?[^"'\s<>\\]+/.exec(html);
  return match ? `${GOOGLE_ORIGIN}${match[0].replace(/&amp;/g, '&')}` : null;
}

export async function readPlaceJson(
  fetch: MapsFetch,
  pageAnswer: PageAnswerFetch,
  { pageUrl, id }: { pageUrl: string; id: string },
  signal?: AbortSignal,
): Promise<unknown[]> {
  const url = preloadedUrl((await readMapsPage(fetch, pageUrl, signal)).text);
  const root = url && !new URL(url).searchParams.has('sig') ? await readArray(fetch, url, signal) : null;
  return root ?? readPageAnswer(pageAnswer, pageUrl, { kind: 'place', about: aboutPlace(id) }, signal);
}
