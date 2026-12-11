import type { BlockedRefresh } from '../downloader/downloadVideo';
import { sendLog } from '../helpers';
import { fetchYoutubeVideoInfo } from '../youtubeVideoInfo';
import type { YoutubeVideoInfo } from '../youtubeVideoInfo';

export type YoutubePageSession = Required<Pick<YoutubeVideoInfo, 'visitorData'>> & Pick<YoutubeVideoInfo, 'playerJsVersion'>;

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

export function pageSessionArgs(session: YoutubePageSession): string[] {
  const youtube = [
    'player_client=visionos',
    'player_skip=webpage',
    `visitor_data=${session.visitorData}`,
    ...(session.playerJsVersion ? [`player_js_version=${session.playerJsVersion}`] : []),
  ];
  return ['--extractor-args', `youtube:${youtube.join(';')}`];
}

export async function refreshYoutubeSession(videoId: string, signal?: AbortSignal): Promise<BlockedRefresh> {
  const session = await readYoutubePageSession(videoId, signal);
  return session ? { extraArgs: pageSessionArgs(session) } : false;
}
