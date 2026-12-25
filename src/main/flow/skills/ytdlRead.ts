import { sendLog } from '../../helpers';
import type { DownloadKind, YtdlChoice, YtdlDestination } from '../../../shared/ytdl';
import { siteLabel } from '../../../shared/linkSites/rows';
import type { StepProgress } from '../../../shared/stepProgress';
import { ReadCache, readThrough, type CachedRead } from '../../downloader/readCache';
import { FlowUserError } from '../userError';
import { readAccessOf } from './readAccess';
import { VIDEO_SITES, videoPageHeldBack } from './videoSites';
import type { VideoInfo } from './videoSites';
import { PLAYLIST_KIND } from '../../../shared/linkSites/types';
import type { VideoRef, VideoSiteId } from '../../../shared/linkSites/types';
import { parseBotPlatform } from '../../../shared/types';

export function resolveYtdlDestination(raw: string | undefined, triggerPlatform: string | undefined): YtdlDestination {
  const choice = (raw ?? '').trim().toLowerCase();
  if (choice === 'telegram' || choice === 'local') return choice;
  const platform = parseBotPlatform(triggerPlatform);
  return platform === 'telegram' || platform === 'lineSelf' ? platform : 'local';
}

export const READING_NOTICE_MS = 3_000;

export async function readVideo(
  ref: VideoRef,
  config: Readonly<Record<string, string>>,
  signal?: AbortSignal,
  onProgress?: (progress: StepProgress) => void,
  partialOk = false,
): Promise<VideoInfo> {
  return (await readVideoCached(ref, config, signal, onProgress, partialOk)).value;
}

export const VIDEO_READ_TTL_MS = 60 * 60_000;

const videoReads = new ReadCache<VideoInfo>();

function videoReadKey(ref: VideoRef, signIn: string): string {
  return [ref.site, ref.url, ref.variant ?? '', signIn].join('|');
}

export async function readVideoCached(
  ref: VideoRef,
  config: Readonly<Record<string, string>>,
  signal?: AbortSignal,
  onProgress?: (progress: StepProgress) => void,
  partialOk = false,
): Promise<CachedRead<VideoInfo>> {
  if (isPlaylist(ref)) throw playlistRefused(ref.site);
  const { signIn, interactive } = readAccessOf(config);
  const read = await readThrough(
    videoReads,
    videoReadKey(ref, signIn),
    VIDEO_READ_TTL_MS,
    () => withReadingNotice(ref.site, onProgress, () => VIDEO_SITES[ref.site].info(ref, signal, { signIn, interactive })),
    { keep: (info) => !info.partial && !info.subtitlesUnread },
  );
  if (read.cached) sendLog(`♻️ [${siteLabel(ref.site)}] ${ref.id}: read a moment ago — not asking the site again`);
  if (read.value.partial && !partialOk) throw videoPageHeldBack(ref.site, 'only the link card was readable');
  return read;
}

export function forgetVideoRead(ref: VideoRef, config: Readonly<Record<string, string>>): void {
  videoReads.delete(videoReadKey(ref, readAccessOf(config).signIn));
}

export function isPlaylist(ref: VideoRef | undefined): boolean {
  return ref?.kind === PLAYLIST_KIND;
}

export function playlistRefused(site: VideoSiteId): FlowUserError {
  const label = siteLabel(site);
  return new FlowUserError('flow.error.videoPlaylist', { site: label }, `The link is a ${label} playlist; downloads take one video at a time`);
}

export async function withReadingNotice<T>(
  site: VideoSiteId,
  onProgress: ((progress: StepProgress) => void) | undefined,
  read: () => Promise<T>,
): Promise<T> {
  const notice = onProgress
    ? setTimeout(() => onProgress(phaseOnly('reading', siteLabel(site))), READING_NOTICE_MS)
    : undefined;
  try {
    return await read();
  } finally {
    clearTimeout(notice);
  }
}

export function qualityList(choices: readonly YtdlChoice[]): string {
  return choices.map((c) => c.label).join(', ');
}

export function phaseOnly(phase: StepProgress['phase'], label: string, sizeBytes: number | null = null, kind: DownloadKind = 'video'): StepProgress {
  return {
    phase, label, percent: null, downloadedBytes: 0, totalBytes: sizeBytes, bytesPerSecond: null, etaSeconds: null,
    ...(kind === 'audio' ? { kind } : {}),
  };
}

export function briefly(
  config: Readonly<Record<string, string>>,
  onProgress: ((progress: StepProgress) => void) | undefined,
): ((progress: StepProgress) => void) | undefined {
  const phase = ONE_LINE_PHASES[config.progress ?? ''];
  if (!onProgress || !phase) return onProgress;
  let told = false;
  return () => {
    if (told) return;
    told = true;
    onProgress(phaseOnly(phase, ''));
  };
}

const ONE_LINE_PHASES: Readonly<Record<string, StepProgress['phase'] | undefined>> = { brief: 'working', preview: 'preview' };
