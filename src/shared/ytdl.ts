import { siteChangedAt } from './linkSites/siteChanged';
import type { SiteChangedMap } from './linkSites/siteChanged';
import type { LinkSiteId } from './linkSites/types';
import type { FlowButton } from './types';

export {
  subtitlesLanguage, DOWNLOAD_MENU, OPEN_TITLE, episodesWord, episodesPick, parseQualityToken,
  parseVideoInput, isVideoMenuMatch, isYtdlMenuWord,
} from './ytdlInput';
export type { YtdlQuality, YtdlInputHint, EpisodesPick, VideoInput } from './ytdlInput';
export {
  TELEGRAM_UPLOAD_LIMIT_BYTES, LINE_VIDEO_SEND_BYTES, TELEGRAM_ALBUM_MAX, formatLimit, isChatDestination,
  LOW_AAC_MAX_KBPS, LOW_AAC_ESTIMATE_KBPS, lowAacEstimateBytes, withLowAudio, formatQuality, buildYtdlChoices,
  MP3_BITRATE_KBPS, MP3_LABEL, mp3Choice, exceedsLimit, formatMegabytes, PREVIEW_MAX_SECONDS, previewQuality,
} from './ytdlChoices';
export type { YtdlDestination, DownloadKind, YtdlPick, YtFormat, YtdlChoice, SizeLimit, YtdlAudioChoice } from './ytdlChoices';
export {
  MAX_FLOW_BUTTONS, MAX_FLOW_BUTTON_LABEL, parseFlowButtons, formatFlowButtons, formatButtonImages,
  withButtonImages, formatButtonLinks, withButtonLinks,
} from './flowButtonText';
export { ytdlSizeList, buildYtdlButtons, startsGroups, buildVideoEntryButtons } from './ytdlMenu';
export type { YtdlMenuLabels } from './ytdlMenu';

export type { FlowButton };

export interface YtdlProgressSample {
  downloadedBytes: number;
  totalBytes: number | null;
}

export interface YtdlProgress {
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  bytesPerSecond: number | null;
  etaSeconds: number | null;
}

const SPEED_WINDOW_MS = 500;
const SPEED_SMOOTHING = 0.3;

export function createYtdlProgress(
  estimateBytes: number | null,
  now: () => number = Date.now,
): (sample: YtdlProgressSample) => YtdlProgress {
  let done = 0;
  let current = 0;
  let currentTotal: number | null = null;
  let mark: { at: number; bytes: number } | null = null;
  let speed: number | null = null;
  return (sample) => {
    if (sample.downloadedBytes < current) done += currentTotal ?? current;
    current = sample.downloadedBytes;
    currentTotal = sample.totalBytes;
    const downloadedBytes = done + current;
    const at = now();
    if (!mark) {
      mark = { at, bytes: downloadedBytes };
    } else if (at - mark.at >= SPEED_WINDOW_MS) {
      const measured = Math.max(0, downloadedBytes - mark.bytes) / ((at - mark.at) / 1000);
      speed = speed === null ? measured : SPEED_SMOOTHING * measured + (1 - SPEED_SMOOTHING) * speed;
      mark = { at, bytes: downloadedBytes };
    }
    const total = estimateBytes ?? (currentTotal === null ? null : done + currentTotal);
    const totalBytes = total === null ? null : Math.max(total, downloadedBytes);
    const percent = totalBytes ? Math.min(99, Math.floor((downloadedBytes / totalBytes) * 100)) : null;
    const etaSeconds = totalBytes !== null && speed !== null && speed > 0
      ? Math.max(0, totalBytes - downloadedBytes) / speed
      : null;
    return { downloadedBytes, totalBytes, percent, bytesPerSecond: speed, etaSeconds };
  };
}

export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '';
  const s = Math.floor(totalSeconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

const FILE_NAME_MAX_BYTES = 200;

const utf8 = new TextEncoder();

function truncateUtf8(text: string, maxBytes: number): string {
  let out = '';
  let bytes = 0;
  for (const ch of text) {
    const size = utf8.encode(ch).length;
    if (bytes + size > maxBytes) break;
    out += ch;
    bytes += size;
  }
  return out;
}

export function safeVideoFileName(title: string, ext: string, tag = ''): string {
  const cleanTag = tag.replace(/[^a-z0-9]/gi, '');
  const suffix = cleanTag ? ` (${cleanTag})` : '';
  const name = safeNameStem(title, FILE_NAME_MAX_BYTES - suffix.length, 'video');
  const cleanExt = ext.replace(/^\./, '').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp4';
  return `${name}${suffix}.${cleanExt}`;
}

export function safeFolderName(name: string, fallback: string): string {
  return safeNameStem(name, FILE_NAME_MAX_BYTES, fallback);
}

function safeNameStem(title: string, maxBytes: number, fallback: string): string {
  const name = truncateUtf8(
    title.normalize('NFC')
      .replace(/[<>:"/\\|?*\t\r\n]/g, ' ')
      .replace(/\p{Cc}/gu, '')
      .replace(/\s+/g, ' ')
      .trim(),
    maxBytes,
  ).replace(/[.\s]+$/, '').trim();
  if (!name) return fallback;
  return WINDOWS_RESERVED.test(name) ? `${name}_` : name;
}

export function numberedFileName(fileName: string, n: number): string {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return `${fileName} (${n})`;
  return `${fileName.slice(0, dot)} (${n})${fileName.slice(dot)}`;
}

export type YtdlToolStatus = 'missing' | 'installing' | 'ready' | 'broken' | 'custom';

export type YtdlFailureCategory =
  | 'youtubeChanged'
  | 'formatMissing'
  | 'blocked'
  | 'restricted'
  | 'live'
  | 'network'
  | 'firewall'
  | 'disk'
  | 'other';

export interface YtdlInstallProgress {
  component: 'yt-dlp' | 'ffmpeg' | 'ffprobe';
  phase: 'download' | 'verify' | 'extract' | 'test';
  receivedBytes: number;
  totalBytes: number;
}

export interface YtdlLastFailure {
  category: YtdlFailureCategory;
  at: string;
  site?: LinkSiteId;
}

export interface YtdlToolsState {
  status: YtdlToolStatus;
  supported: boolean;
  progress?: YtdlInstallProgress;
  ytdlpVersion?: string;
  ffmpegVersion?: string;
  downloadBytes: number;
  location: string;
  nightly: boolean;
  customPaths?: { ytdlp: string; ffmpegDir: string };
  youtubeChangedAt?: string;
  siteChangedAt?: SiteChangedMap;
  lastFailure?: YtdlLastFailure;
  installError?: string;
  lastCheckedAt?: string;
}

export function ytdlDownloadReady(
  state: Pick<YtdlToolsState, 'status' | 'youtubeChangedAt' | 'siteChangedAt'>,
  site: LinkSiteId,
  pausable = true,
): boolean {
  return (state.status === 'ready' || state.status === 'custom') && !(pausable && siteChangedAt(state, site));
}
