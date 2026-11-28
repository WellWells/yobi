import { sendLog } from '../../helpers';
import { audioByGroup } from '../../downloader/hlsPlaylist';
import { estimateBytes, isH264 } from '../../downloader/streamChoices';
import { contentLength, hostAllowlist, type StreamRequestOptions } from '../../downloader/streamFetch';
import { readHlsMedia, readHlsPlaylist } from '../../downloader/streamRead';
import { siteLabel } from '../../../shared/linkSites/rows';
import type { PinVideo } from './pinterestMedia';
import type { XVideoVariant } from './xPosts';

/*
 * Where a newer pin's video can be had: the pin names only its playlist, but the same video lies
 * beside it as one mp4 (H.264 and AAC), under one of three folders by when it was uploaded. A file
 * needs no FFmpeg and LINE takes its address; the playlist is put together when none answers.
 */

const VIDEO_HOST = 'v1.pinimg.com';
/** `/videos/iht/hls/[v2/]ab/cd/ef/<signature>.m3u8` */
const PLAYLIST_PATH = /^\/videos\/[a-z]+\/hls\/(v\d+\/)?((?:[0-9a-f]{2}\/){3}[0-9a-f]{32})\.m3u8$/;

function fileAddresses(playlist: string): string[] {
  const match = PLAYLIST_PATH.exec(new URL(playlist).pathname);
  if (!match) return [];
  const [, version = '', name] = match;
  return [`iht/720p/${name}.mp4`, `iht/expMp4/${version}${name}_720w.mp4`, `mc/720p/${name}.mp4`].map((path) => `https://${VIDEO_HOST}/videos/${path}`);
}

async function fileVersion(video: PinVideo, request: StreamRequestOptions): Promise<XVideoVariant[]> {
  for (const url of fileAddresses(video.playlist)) {
    const sizeBytes = await contentLength(url, request);
    if (sizeBytes) return [{ url, bitrate: 0, width: video.media.width, height: video.media.height, sizeBytes }];
  }
  return [];
}

/** The playlist's best H.264 version, with its sound; none when it has neither. */
export async function streamVersion(video: PinVideo, request: StreamRequestOptions): Promise<XVideoVariant[]> {
  const { master } = await readHlsPlaylist(video.playlist, request);
  const best = (master?.variants ?? []).filter((v) => isH264(v.codecs)).sort((a, b) => b.bandwidth - a.bandwidth)[0];
  if (!master || !best) return [];
  const picture = await readHlsMedia(best.url, request);
  const soundUrl = best.audioGroup ? audioByGroup(master.renditions).get(best.audioGroup) : undefined;
  const sound = soundUrl ? await readHlsMedia(soundUrl, request) : undefined;
  const size = estimateBytes(best.averageBandwidth ?? best.bandwidth, picture.durationS);
  return [{
    url: best.url,
    bitrate: best.bandwidth,
    width: best.width ?? video.media.width,
    height: best.height ?? video.media.height,
    ...(size !== null ? { sizeBytes: size } : {}),
    stream: { site: siteLabel('pinterest'), video: picture, ...(sound ? { audio: sound } : {}), hosts: [VIDEO_HOST] },
  }];
}

export function pinVideoRequest(signal: AbortSignal | undefined): StreamRequestOptions {
  return { isAllowedHost: hostAllowlist([VIDEO_HOST]), ...(signal ? { signal } : {}) };
}

/** Fills in the video's file, else its streams; none when neither can be had. A Stop ends the read. */
export async function findPinVideo(video: PinVideo, signal: AbortSignal | undefined): Promise<void> {
  const request = pinVideoRequest(signal);
  for (const source of [fileVersion, streamVersion]) {
    try {
      video.media.variants = await source(video, request);
      if (video.media.variants.length > 0) return;
    } catch (err) {
      signal?.throwIfAborted();
      sendLog(`📌 [Pinterest] Video ${source === fileVersion ? 'file' : 'stream'} not found: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
