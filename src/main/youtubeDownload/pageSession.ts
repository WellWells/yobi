import type { BlockedRefresh } from '../downloader/downloadVideo';
import { sendLog } from '../helpers';
import { fetchYoutubeVideoInfo } from '../youtubeVideoInfo';
import type { YoutubeVideoInfo } from '../youtubeVideoInfo';

/*
 * The visitor session of a watch page Yobi itself read (through Chromium's network stack, the
 * clearance pass included), for the two ways round a yt-dlp download YouTube refused (`blocked`:
 * "Sign in to confirm you're not a bot", HTTP 429). YouTube's player answers a request with no
 * visitor session, or one it distrusts, with that sign-in check; the same player request plays
 * with the `X-Goog-Visitor-Id` a page read has just been given.
 *
 * 1. yt-dlp is asked once more with that session (`visitor_data`) and the page's player version,
 *    skipping its own watch-page and config requests (`player_skip=webpage,configs`) — the request
 *    the 429 had hit. yt-dlp's README pairs `visitor_data` with exactly that skip and no visitor
 *    cookies; the only cookie it is given for YouTube is Google's pass, never a visitor's.
 * 2. Still refused: Yobi downloads the video itself (`youtubeOwnDownload.ts`), with the same session.
 *
 * Only the video being downloaded is read, every time afresh; nothing is kept between downloads.
 */

export type YoutubePageSession = Required<Pick<YoutubeVideoInfo, 'visitorData'>> & Pick<YoutubeVideoInfo, 'playerJsVersion'>;

/**
 * The session of one fresh read of the video's watch page, or null when the page did not play
 * (bot check on every read, unplayable) or named no session. A Stop rejects as it was.
 */
export async function readYoutubePageSession(videoId: string, signal?: AbortSignal): Promise<YoutubePageSession | null> {
  let info: YoutubeVideoInfo;
  try {
    info = await fetchYoutubeVideoInfo(videoId, signal);
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`[Ytdl] YouTube: Yobi's own read of ${videoId} failed too (${err instanceof Error ? err.message : String(err)})`);
    return null;
  }
  if (info.playability !== 'ok' || !info.visitorData) {
    sendLog(`[Ytdl] YouTube: Yobi's own read of ${videoId} gave no session to retry with (${info.playability})`);
    return null;
  }
  return { visitorData: info.visitorData, ...(info.playerJsVersion ? { playerJsVersion: info.playerJsVersion } : {}) };
}

/**
 * yt-dlp's options for the session: its YouTube extractor arguments, after the site's own. Both
 * values were checked for shape when the page was read (`pageSessionOf`); neither holds `;` or `,`,
 * which separate the arguments.
 */
export function pageSessionArgs(session: YoutubePageSession): string[] {
  const youtube = [
    'player_skip=webpage,configs',
    `visitor_data=${session.visitorData}`,
    ...(session.playerJsVersion ? [`player_js_version=${session.playerJsVersion}`] : []),
  ];
  return ['--extractor-args', `youtube:${youtube.join(';')}`];
}

/** `refreshBlocked` for YouTube: one retry with a fresh page session, none without one. */
export async function refreshYoutubeSession(videoId: string, signal?: AbortSignal): Promise<BlockedRefresh> {
  const session = await readYoutubePageSession(videoId, signal);
  return session ? { extraArgs: pageSessionArgs(session) } : false;
}
