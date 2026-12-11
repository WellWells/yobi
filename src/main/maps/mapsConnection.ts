import { config } from '../config';
import { NAVIGATION_HEADERS, stayOnHosts } from '../flow/skills/siteFetch';
import { fetchPlaceReviews, isAllowedMapsHost } from '../mapReviews';
import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';
import { fetchRawResponse } from '../pageLoader';
import { userAgentForUrl } from '../userAgent';
import { createMapsMcpServer } from './mapsMcpServer';
import { createMapsService, type MapsService } from './mapsService';
import type { MapsFetch } from './mapsSource';

const stayOnGoogle = stayOnHosts('Google Maps', isAllowedMapsHost);

const fetchMaps: MapsFetch = async (url, signal) => {
  const { status, text, finalUrl } = await fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), ...NAVIGATION_HEADERS },
    validateRedirectHost: stayOnGoogle,
    signal,
  });
  return { status, text, finalUrl };
};

let service: MapsService | null = null;

export function mapsService(): MapsService {
  service ??= createMapsService({
    fetch: fetchMaps, reviews: fetchPlaceReviews, hl: () => config.locale, now: () => new Date(),
  });
  return service;
}

export async function connectMapsMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  return connectInProcess(createMapsMcpServer(mapsService()), clientName, clientVersion);
}
