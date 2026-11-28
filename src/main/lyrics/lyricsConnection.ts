/**
 * Builds the live, in-process Lyrics MCP connection: the LRCLIB service on Electron's network
 * stack (a plain GET, no cookies, lrclib.net only), behind an MCP server linked to an SDK Client.
 * Loaded lazily by the registry; opencc loads on the first find.
 */
import { fetchRawResponse } from '../pageLoader';
import { getAppVersion } from '../appVersion';
import { stayOnHosts } from '../flow/skills/siteFetch';
import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';
import { createLyricsMcpServer } from './lyricsMcpServer';
import { createLyricsService, foldScript, makeFold, type LyricsFetch, type LyricsService } from './lyricsService';
import { fetchYoutubeLinkCard, fetchYoutubeVideoInfo } from '../youtubeVideoInfo';
import { pickCaptionTrack, readYoutubeCaptions } from '../youtubeCaptions';
import { cuesFromJson3, normalizeCues } from '../flow/skills/srt';
import { findMusicRecording, readMusicLyrics } from './youtubeLyrics';
import { readGenius } from './genius';
import { resolveLyrics, type LyricsRequest, type LyricsSources } from './lyricsOutput';

export { foldScript };

const LRCLIB_HOST = 'lrclib.net';

const stayOnLrclib = stayOnHosts('LRCLIB', (host) => host === LRCLIB_HOST);

const fetchLrclib: LyricsFetch = async (url, signal) => {
  const { status, text } = await fetchRawResponse(url, {
    // LRCLIB asks clients to name themselves; the app name and version only.
    headers: { 'User-Agent': `Yobi/${getAppVersion()}`, Accept: 'application/json' },
    validateRedirectHost: stayOnLrclib,
    signal,
  });
  return { status, text };
};

let service: LyricsService | null = null;

/** The one service, for the connector and the release self-test. */
export function lyricsService(): LyricsService {
  service ??= createLyricsService(fetchLrclib, foldScript);
  return service;
}

export async function findLyrics(input: LyricsRequest, signal: AbortSignal) {
  const fold = makeFold(await foldScript());
  const sources: LyricsSources = {
    catalog: lyricsService(),
    recording: (query, stop) => findMusicRecording(query, stop, fold),
    video: async (id, stop) => {
      try {
        return await fetchYoutubeLinkCard(id, stop);
      } catch {
        stop.throwIfAborted();
        return fetchYoutubeVideoInfo(id, stop);
      }
    },
    captions: async (id, stop) => {
      const info = await fetchYoutubeVideoInfo(id, stop);
      const track = pickCaptionTrack(info.captionTracks, info.defaultCaptionTrack, info.spokenLanguage);
      if (!track) return null;
      const cues = normalizeCues(cuesFromJson3(await readYoutubeCaptions(id, track, stop)));
      return { text: cues.map((cue) => cue.text).join('\n'), language: track.languageCode, auto: track.asr };
    },
    music: (query, id, stop) => readMusicLyrics(query, id, stop, fold),
    genius: (query, stop) => readGenius(query, stop, fold),
  };
  return resolveLyrics(input, sources, signal);
}

export async function connectLyricsMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  return connectInProcess(createLyricsMcpServer(findLyrics), clientName, clientVersion);
}
