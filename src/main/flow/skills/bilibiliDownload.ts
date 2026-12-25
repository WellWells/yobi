import { parseResolvedBilibiliUrl } from '../../../shared/linkSites/bilibiliLinks';
import type { VideoRef } from '../../../shared/linkSites/types';
import { LOW_AAC_MAX_KBPS, MP3_BITRATE_KBPS } from '../../../shared/ytdl';
import type { YtdlDestination, YtdlPick } from '../../../shared/ytdl';
import { mp3Args } from '../../downloader/ytdlpArgs';

export const BILIBILI_TOKEN_COOKIE = 'X-BILI-SEC-TOKEN';

export const BILIBILI_FORMAT = 'bv*[vcodec^=avc1]+ba[acodec^=mp4a]/bv*[vcodec^=avc1]+ba[ext=m4a]';

export const BILIBILI_LOW_AUDIO_FORMAT = `bv*[vcodec^=avc1]+ba[acodec^=mp4a][abr<=${LOW_AAC_MAX_KBPS}]/${BILIBILI_FORMAT}`;

export const BILIBILI_AUDIO_FORMAT = 'ba[acodec^=mp4a]/ba';

export const BILIBILI_PIECE_BYTES = 8 * 1024 * 1024;

function isLines(quality: number): boolean {
  return Number.isInteger(quality) && quality >= 144 && quality <= 4_320;
}

export function bilibiliSiteArgs(
  ref: VideoRef,
  quality: YtdlPick,
  destination: YtdlDestination = 'local',
  lowAudio = false,
): string[] {
  const link = parseResolvedBilibiliUrl(ref.url);
  if (!link || link.url !== ref.url || link.id !== ref.id) throw new Error('not a bilibili video page');
  const pieces = ['--http-chunk-size', String(BILIBILI_PIECE_BYTES)];
  if (quality === 'mp3') return ['-f', BILIBILI_AUDIO_FORMAT, ...pieces, ...mp3Args(MP3_BITRATE_KBPS[destination])];
  if (quality !== 'best' && !isLines(quality)) throw new Error(`not a bilibili quality: ${quality}`);
  return [
    '-f',
    lowAudio && destination === 'telegram' ? BILIBILI_LOW_AUDIO_FORMAT : BILIBILI_FORMAT,
    ...(quality === 'best' ? [] : ['-S', `res:${quality}`]),
    ...pieces,
    '--merge-output-format',
    'mp4',
  ];
}
