/**
 * Builds the live, in-process Yahoo Realtime MCP connection: the service on Electron's network
 * stack (a plain GET, no cookies: Yahoo serves a visitor everything these tools read), behind an
 * MCP server linked to an SDK Client. Loaded lazily by the registry.
 */
import { fetchRawResponse } from '../pageLoader';
import { userAgentForUrl } from '../userAgent';
import { NAVIGATION_HEADERS, stayOnHosts } from '../flow/skills/siteFetch';
import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';
import { createYahooRealtimeMcpServer } from './yahooRealtimeMcpServer';
import { createYahooRealtimeService, type YahooRealtimeFetch, type YahooRealtimeService } from './yahooRealtimeService';

const YAHOO_HOST = 'search.yahoo.co.jp';

const stayOnYahoo = stayOnHosts('Yahoo Realtime Search', (host) => host === YAHOO_HOST);

const fetchYahoo: YahooRealtimeFetch = async (url, kind, signal) => {
  const { status, text } = await fetchRawResponse(url, {
    headers: {
      'User-Agent': userAgentForUrl(url),
      ...(kind === 'page' ? NAVIGATION_HEADERS : { Accept: 'application/json' }),
    },
    validateRedirectHost: stayOnYahoo,
    signal,
  });
  return { status, text };
};

let service: YahooRealtimeService | null = null;

/** The one service, for the connector and the release self-test. */
export function yahooRealtimeService(): YahooRealtimeService {
  service ??= createYahooRealtimeService(fetchYahoo);
  return service;
}

export async function connectYahooRealtimeMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  return connectInProcess(createYahooRealtimeMcpServer(yahooRealtimeService()), clientName, clientVersion);
}
