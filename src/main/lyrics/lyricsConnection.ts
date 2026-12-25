import { fetchRawResponse } from '../pageLoader';
import { getAppVersion } from '../appVersion';
import { stayOnHosts } from '../flow/skills/siteFetch';
import { connectInProcess, type InProcessConnection } from '../mcp/inProcessServer';
import { createLyricsMcpServer } from './lyricsMcpServer';
import { createLyricsService, foldScript, makeFold, type LyricsFetch, type LyricsService } from './lyricsService';
import { fetchYoutubeLinkCard, fetchYoutubeVideoInfo } from '../youtubeVideoInfo';
import { sendLog } from '../helpers';
import { pickCaptionTrack, readYoutubeCaptions } from '../youtubeCaptions';
import { cuesFromJson3, normalizeCues } from '../flow/skills/srt';
import { findMusicRecording, findRenamedSong, readMusicLyrics } from './youtubeLyrics';
import { namedTogether } from './renamedSong';
import { readGenius } from './genius';
import { resolveLyrics, type LyricsRequest, type LyricsSources } from './lyricsOutput';

export { foldScript };

const LRCLIB_HOST = 'lrclib.net';

const stayOnLrclib = stayOnHosts('LRCLIB', (host) => host === LRCLIB_HOST);

const fetchLrclib: LyricsFetch = async (url, signal) => {
  const { status, text } = await fetchRawResponse(url, {
    headers: { 'User-Agent': `Yobi/${getAppVersion()}`, Accept: 'application/json' },
    validateRedirectHost: stayOnLrclib,
    signal,
  });
  return { status, text };
};

let service: LyricsService | null = null;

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
      const file = await readYoutubeCaptions(id, track, stop).catch((err: unknown) => {
        if (!stop.aborted) sendLog(`[Lyrics] ${err instanceof Error ? err.message : String(err)}`);
        throw err;
      });
      const cues = normalizeCues(cuesFromJson3(file));
      return { text: cues.map((cue) => cue.text).join('\n'), language: track.languageCode, auto: track.asr };
    },
    music: (query, id, stop) => readMusicLyrics(query, id, stop, fold),
    genius: (query, stop) => readGenius(query, stop, fold),
    renamed: async (query, stop) => {
      const song = await findRenamedSong(query, stop, fold);
      if (!song) return null;
      const { youtubeService } = await import('../youtube/youtubeSource');
      const words = `${query.artist ?? ''} ${query.title}`.trim();
      const { videos } = await youtubeService().search({ query: words, sort: 'relevance', offset: 0, limit: 10 }, stop);
      return namedTogether(query.title, song.title, videos.map((video) => video.title), fold) ? song : null;
    },
  };
  return resolveLyrics(input, sources, signal);
}

export async function connectLyricsMcp(clientName: string, clientVersion: string): Promise<InProcessConnection> {
  return connectInProcess(createLyricsMcpServer(findLyrics), clientName, clientVersion);
}
