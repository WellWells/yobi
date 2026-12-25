export const TELEGRAM_UPLOAD_LIMIT_BYTES = 49_000_000;

export const LINE_VIDEO_SEND_BYTES = 200_000_000;

export const TELEGRAM_ALBUM_MAX = 10;

export function formatLimit(bytes: number): string {
  if (bytes === TELEGRAM_UPLOAD_LIMIT_BYTES) return '50 MB';
  if (bytes >= 1_000_000_000) return `${Math.round((bytes / 2 ** 30) * 10) / 10} GB`;
  return formatMegabytes(bytes);
}

export type YtdlDestination = 'telegram' | 'lineSelf' | 'local';

export function isChatDestination(destination: YtdlDestination): destination is 'telegram' | 'lineSelf' {
  return destination !== 'local';
}

export type DownloadKind = 'video' | 'audio';

export type YtdlPick = number | 'best' | 'mp3';

export interface YtFormat {
  itag?: number;
  mimeType?: string;
  width?: number;
  height?: number;
  fps?: number;
  bitrate?: number;
  contentLength?: string | number;
  qualityLabel?: string;
  audioChannels?: number;
}

export interface YtdlChoice {
  quality: number;
  label: string;
  sizeBytes: number | null;
  portrait: boolean;
  telegramPlayable: boolean;
  lowAudio?: true;
}

export const LOW_AAC_MAX_KBPS = 80;

export const LOW_AAC_ESTIMATE_KBPS = 49;

export function lowAacEstimateBytes(durationS: number): number | null {
  return Number.isFinite(durationS) && durationS > 0 ? Math.round((durationS * LOW_AAC_ESTIMATE_KBPS * 1_000) / 8) : null;
}

export type SizeLimit = number | null;

export function withLowAudio(
  choice: YtdlChoice,
  lowAudioSizeBytes: number | null,
  destination: YtdlDestination,
  limitBytes: SizeLimit = TELEGRAM_UPLOAD_LIMIT_BYTES,
): YtdlChoice {
  if (destination !== 'telegram' || limitBytes === null || !exceedsLimit(choice, limitBytes) || lowAudioSizeBytes === null) return choice;
  return lowAudioSizeBytes <= limitBytes ? { ...choice, sizeBytes: lowAudioSizeBytes, lowAudio: true } : choice;
}

function lengthOf(format: YtFormat): number | null {
  const n = Number(format.contentLength);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function isVideo(format: YtFormat): boolean {
  return (format.mimeType ?? '').startsWith('video/') && typeof format.height === 'number';
}

function isAudio(format: YtFormat): boolean {
  return (format.mimeType ?? '').startsWith('audio/');
}

function isH264(format: YtFormat): boolean {
  return /codecs="?avc1/i.test(format.mimeType ?? '');
}

function isStereoAac(format: YtFormat): boolean {
  return /codecs="?mp4a/i.test(format.mimeType ?? '') && (format.audioChannels ?? 2) <= 2;
}

export function formatQuality(format: YtFormat): number | null {
  const label = /^(\d{3,4})p/.exec(format.qualityLabel ?? '');
  if (label) return Number(label[1]);
  if (typeof format.width === 'number' && typeof format.height === 'number') {
    return Math.min(format.width, format.height);
  }
  return null;
}

function largest(formats: YtFormat[]): YtFormat | undefined {
  return [...formats].sort((a, b) => (lengthOf(b) ?? 0) - (lengthOf(a) ?? 0) || (b.bitrate ?? 0) - (a.bitrate ?? 0))[0];
}

function lowAacBytes(aac: readonly YtFormat[], durationS: number): number | null {
  const low = largest(aac.filter((f) => (f.bitrate ?? Infinity) <= LOW_AAC_MAX_KBPS * 1_000 && lengthOf(f) !== null));
  return low ? lengthOf(low) : lowAacEstimateBytes(durationS);
}

export function buildYtdlChoices(
  formats: YtFormat[],
  destination: YtdlDestination,
  includeSmall = false,
  durationS = 0,
  limitBytes: SizeLimit = TELEGRAM_UPLOAD_LIMIT_BYTES,
): YtdlChoice[] {
  const videos = formats.filter(isVideo);
  const audios = formats.filter(isAudio);
  const aac = audios.filter(isStereoAac);
  const lowAudio = lowAacBytes(aac, durationS);
  const byQuality = new Map<number, YtFormat[]>();
  for (const format of videos) {
    const quality = formatQuality(format);
    if (quality === null) continue;
    byQuality.set(quality, [...(byQuality.get(quality) ?? []), format]);
  }
  const choices: YtdlChoice[] = [];
  for (const [quality, group] of byQuality) {
    const h264 = group.filter(isH264);
    const telegramPlayable = h264.length > 0 && aac.length > 0;
    const video = h264.length > 0 ? largest(h264) : largest(group);
    const audio = aac.length > 0 ? largest(aac) : largest(audios);
    if (!video) continue;
    const videoBytes = lengthOf(video);
    const audioBytes = audio ? lengthOf(audio) : 0;
    const sizeBytes = videoBytes !== null && audioBytes !== null ? videoBytes + audioBytes : null;
    const fps = Math.max(...group.map((f) => f.fps ?? 0));
    const choice: YtdlChoice = {
      quality,
      label: fps > 30 ? `${quality}p${fps}` : `${quality}p`,
      sizeBytes,
      portrait: (video.height ?? 0) > (video.width ?? 0),
      telegramPlayable,
    };
    const lowSize = telegramPlayable && videoBytes !== null && lowAudio !== null ? videoBytes + lowAudio : null;
    choices.push(withLowAudio(choice, lowSize, destination, limitBytes));
  }
  choices.sort((a, b) => a.quality - b.quality);
  if (includeSmall) return choices;
  const large = choices.filter((c) => c.quality >= 360);
  return large.length > 0 ? large : choices;
}

export const MP3_BITRATE_KBPS: Readonly<Record<YtdlDestination, number>> = { telegram: 128, lineSelf: 192, local: 192 };

export const MP3_LABEL = 'MP3';

export interface YtdlAudioChoice {
  kind: 'audio';
  label: string;
  bitrateKbps: number;
  sizeBytes: number | null;
}

export function mp3Choice(durationS: number, destination: YtdlDestination): YtdlAudioChoice {
  const bitrateKbps = MP3_BITRATE_KBPS[destination];
  const sizeBytes = Number.isFinite(durationS) && durationS > 0 ? Math.round((durationS * bitrateKbps * 1000) / 8) : null;
  return { kind: 'audio', label: MP3_LABEL, bitrateKbps, sizeBytes };
}

export function exceedsLimit(choice: Pick<YtdlChoice, 'sizeBytes'>, limitBytes: SizeLimit): boolean {
  return limitBytes !== null && choice.sizeBytes !== null && choice.sizeBytes > limitBytes;
}

export function formatMegabytes(bytes: number): string {
  const mb = bytes / 1_000_000;
  return `${mb >= 10 ? Math.round(mb) : Math.max(0.1, Math.round(mb * 10) / 10)} MB`;
}

export const PREVIEW_MAX_SECONDS = 20 * 60;
const PREVIEW_480_SECONDS = 10 * 60;
const PREVIEW_MIN_QUALITY = 360;

export function previewQuality(choices: readonly YtdlChoice[], durationS: number, limitBytes: SizeLimit): number | null {
  if (!(durationS > 0) || durationS > PREVIEW_MAX_SECONDS) return null;
  const most = durationS <= PREVIEW_480_SECONDS ? 480 : PREVIEW_MIN_QUALITY;
  const fits = choices.filter((c) => c.quality >= PREVIEW_MIN_QUALITY && c.quality <= most && c.sizeBytes !== null && !exceedsLimit(c, limitBytes));
  return fits.length > 0 ? Math.max(...fits.map((c) => c.quality)) : null;
}
