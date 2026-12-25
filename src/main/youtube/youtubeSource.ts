import { stayOnHosts } from '../flow/skills/siteFetch';
import { fetchRawResponse } from '../pageLoader';
import { userAgentForUrl } from '../userAgent';
import { youtubeClearanceCookie } from '../youtubeClearance';
import type { YoutubeFetch } from './innertube';
import { createYoutubeService } from './youtubeService';
import type { YoutubeService } from './youtubeService';
import { askerLocale } from '../askerLanguage';

const stayOnYoutube = stayOnHosts('YouTube', (host) => host === 'youtube.com' || host.endsWith('.youtube.com'));

const fetchYoutube: YoutubeFetch = async ({ url, json, signal }) => {
  const pass = await youtubeClearanceCookie();
  const { status, text } = await fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), Cookie: pass ? `SOCS=CAI; ${pass}` : 'SOCS=CAI' },
    validateRedirectHost: stayOnYoutube,
    ...(json ? { origin: 'https://www.youtube.com', post: { contentType: 'application/json', body: json } } : {}),
    ...(signal ? { signal } : {}),
  });
  return { status, text };
};

let service: YoutubeService | null = null;

export function youtubeService(): YoutubeService {
  service ??= createYoutubeService({ fetch: fetchYoutube, hl: () => askerLocale() });
  return service;
}
