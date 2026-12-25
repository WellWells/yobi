import { NAVIGATION_HEADERS, stayOnHosts } from '../flow/skills/siteFetch';
import { fetchPlaceReviews, isAllowedMapsHost } from '../mapReviews';
import { readHiddenMapsPage } from '../mapsHiddenPage';
import { pageAnswerScript, parsePageAnswer } from '../mapsPageAnswer';
import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';
import { fetchRawResponse } from '../pageLoader';
import { userAgentForUrl } from '../userAgent';
import { createMapsMcpServer } from './mapsMcpServer';
import { createMapsService, type MapsService } from './mapsService';
import type { MapsFetch, PageAnswerFetch } from './mapsSource';
import { askerLocale } from '../askerLanguage';

const stayOnGoogle = stayOnHosts('Google Maps', isAllowedMapsHost);

const fetchMaps: MapsFetch = async (url, signal) => {
  const { status, text, finalUrl } = await fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), ...NAVIGATION_HEADERS },
    validateRedirectHost: stayOnGoogle,
    signal,
  });
  return { status, text, finalUrl };
};

export const openMapsPage: PageAnswerFetch = (pageUrl, question, signal) => {
  const { pathname, search } = new URL(pageUrl);
  return readHiddenMapsPage(
    pageUrl,
    null,
    async (evaluate) => parsePageAnswer(await evaluate(pageAnswerScript(question, pathname + search))),
    undefined,
    signal,
  );
};

let service: MapsService | null = null;

export function mapsService(): MapsService {
  service ??= createMapsService({
    fetch: fetchMaps, pageAnswer: openMapsPage, reviews: fetchPlaceReviews, hl: () => askerLocale(), now: () => new Date(),
  });
  return service;
}

export async function connectMapsMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  return connectInProcess(createMapsMcpServer(mapsService()), clientName, clientVersion);
}
