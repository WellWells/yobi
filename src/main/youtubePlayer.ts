import { fetchRawResponse } from './pageLoader';
import { userAgentForUrl } from './userAgent';
import { youtubeClearanceCookie } from './youtubeClearance';
import { readYoutubePageSession } from './youtubeDownload/pageSession';

const PLAYER_URL = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
const YOUTUBE_ORIGIN = 'https://www.youtube.com';

export const VISIONOS_CLIENT = {
  clientName: 'VISIONOS',
  clientVersion: '1.02',
  deviceMake: 'Apple',
  deviceModel: 'RealityDevice17,1',
  osName: 'visionOS',
  osVersion: '26.5.23O471',
  hl: 'en',
  timeZone: 'UTC',
  utcOffsetMinutes: 0,
} as const;
const VISIONOS_CLIENT_ID = '101';

export function visionosPlayerBody(videoId: string): string {
  return JSON.stringify({ context: { client: VISIONOS_CLIENT }, videoId, contentCheckOk: true, racyCheckOk: true });
}

export function stayOnYoutubeWww(host: string): void {
  if (host !== 'www.youtube.com') throw new Error(`YouTube redirected to ${host}`);
}

export async function askYoutubePlayer(videoId: string, signal?: AbortSignal): Promise<string> {
  const session = await readYoutubePageSession(videoId, signal);
  if (!session) throw new Error('the watch page gave no session');
  const pass = await youtubeClearanceCookie();
  const { status, text } = await fetchRawResponse(PLAYER_URL, {
    headers: {
      'User-Agent': userAgentForUrl(PLAYER_URL),
      'X-Youtube-Client-Name': VISIONOS_CLIENT_ID,
      'X-Youtube-Client-Version': VISIONOS_CLIENT.clientVersion,
      'X-Goog-Visitor-Id': decodeURIComponent(session.visitorData),
      ...(pass ? { Cookie: pass } : {}),
    },
    origin: YOUTUBE_ORIGIN,
    post: { contentType: 'application/json', body: visionosPlayerBody(videoId) },
    validateRedirectHost: stayOnYoutubeWww,
    ...(signal ? { signal } : {}),
  });
  if (status >= 400) throw new Error(`the player answered HTTP ${status}`);
  return text;
}
