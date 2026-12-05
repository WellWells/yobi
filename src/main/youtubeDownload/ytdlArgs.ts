import { LOW_AAC_MAX_KBPS, MP3_BITRATE_KBPS, isChatDestination } from '../../shared/ytdl';
import type { YtdlDestination, YtdlPick } from '../../shared/ytdl';
import { mp3Args } from '../downloader/ytdlpArgs';

export type { YtdlProgressLine } from '../downloader/ytdlpArgs';

const CANONICAL_WATCH_URL = /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/;

export function ytdlFormatSelector(quality: number | 'best', destination: YtdlDestination, lowAudio = false): string {
  const q = quality;
  const video = q === 'best' ? 'bv*' : `bv*[format_note^=${q}p]`;
  const common = q === 'best' ? 'bv*+ba/b' : `bv*[format_note^=${q}p]+ba/b[format_note^=${q}p]/bv*[height=${q}]+ba/b[height=${q}]`;
  const h264 = `${video}[vcodec^=avc1]`;
  const usual = `${h264}+ba[ext=m4a][audio_channels<=2]/${h264}+ba[ext=m4a]/${h264}+ba/${common}`;
  return lowAudio && isChatDestination(destination) ? `${h264}+ba[ext=m4a][audio_channels<=2][abr<=${LOW_AAC_MAX_KBPS}]/${usual}` : usual;
}

export const YOUTUBE_AUDIO_FORMAT = 'ba/b';

export function youtubeSiteArgs(url: string, quality: YtdlPick, destination: YtdlDestination, lowAudio = false): string[] {
  if (!CANONICAL_WATCH_URL.test(url)) throw new Error('yt-dlp only takes a canonical YouTube watch URL');
  if (quality === 'mp3') return ['-f', YOUTUBE_AUDIO_FORMAT, ...mp3Args(MP3_BITRATE_KBPS[destination])];
  if (quality !== 'best' && (!Number.isInteger(quality) || quality < 1 || quality > 10_000)) {
    throw new Error(`invalid quality ${String(quality)}`);
  }
  return [
    '-f',
    ytdlFormatSelector(quality, destination, lowAudio),
    '--merge-output-format',
    isChatDestination(destination) ? 'mp4' : 'mp4/mkv',
  ];
}
