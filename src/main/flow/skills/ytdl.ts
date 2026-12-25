import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { sendLog } from '../../helpers';
import { getLangCache, t } from '../../i18n';
import {
  YtdlError,
  cleanupYtdlJobs,
  createYtdlJobDir,
  findYtdlJob,
  getYtdlToolsState,
  removeYtdlJobDir,
  writeYtdlJobRecord,
} from '../../youtubeDownload';
import type { YtdlJobRecord } from '../../youtubeDownload';
import { largeUploadReady } from '../../telegram/largeUpload';
import {
  createYtdlProgress, exceedsLimit, formatDuration, formatLimit, formatMegabytes, isChatDestination,
  mp3Choice, parseQualityToken, safeVideoFileName, subtitlesLanguage,
} from '../../../shared/ytdl';
import type { DownloadKind, SizeLimit, YtdlChoice, YtdlDestination, YtdlFailureCategory, YtdlPick, YtdlProgressSample } from '../../../shared/ytdl';
import { matchVideoRef, siteLabel, videoHasSubtitles, videoIsAudioOnly, videoIsWordsOnly } from '../../../shared/linkSites/rows';
import { siteChangedAt } from '../../../shared/linkSites/siteChanged';
import type { StepProgress } from '../../../shared/stepProgress';
import { SPACE_FACTOR, fetchLimitFor, freeDiskBytes, streamCapBytes } from '../../downloader/fetchLimits';
import { StreamTooLargeError } from '../../downloader/streamTypes';
import { countDownload } from '../../downloader/usage';
import { downloadSpeedText } from '../../downloader/downloadSpeed';
import { FlowUserError } from '../userError';
import { downloadsFolder } from './fileOps';
import { saveIntoFolder } from './savedDownloads';
import { VIDEO_SITES, downloadSiteVideo, pausesForYtdlp } from './videoSites';
import type { VideoInfo } from './videoSites';
import type { VideoRef, VideoSiteId } from '../../../shared/linkSites/types';
import { chatSendLimitBytes, choicesWithinCap, downloadLimitBytes, overCap, ytdlAccessFor } from './ytdlAccess';
import type { YtdlAccess } from './ytdlAccess';
import { readVideoSubtitles, saveSubtitles } from './ytdlSubtitles';
import {
  resolveYtdlDestination, readVideo, readVideoCached, forgetVideoRead, isPlaylist, playlistRefused,
  withReadingNotice, qualityList, phaseOnly, briefly,
} from './ytdlRead';

export { resolveYtdlDestination, READING_NOTICE_MS, VIDEO_READ_TTL_MS } from './ytdlRead';
export { execYoutubeInfo } from './ytdlInfo';

function overCapError(label: string | null, sizeBytes: number | null, allowed: readonly YtdlChoice[], limitBytes: SizeLimit): FlowUserError {
  const limit = formatLimit(limitBytes ?? 0);
  if (label === null || sizeBytes === null || allowed.length === 0) {
    return new FlowUserError('flow.error.ytdlOverCapNone', { limit }, `No quality of this video fits the ${limit} this bot user may download`);
  }
  const size = formatMegabytes(sizeBytes);
  const available = qualityList(allowed);
  return new FlowUserError(
    'flow.error.ytdlOverCap',
    { quality: label, size, available, limit },
    `${label} is about ${size}, over the ${limit} this bot user may download (fits: ${available})`,
  );
}

export const FAILURE_KEYS: Record<YtdlFailureCategory, string> = {
  youtubeChanged: 'flow.error.ytdlBroken',
  formatMissing: 'flow.error.ytdlFormatMissing',
  blocked: 'flow.error.ytdlBlocked',
  restricted: 'flow.error.ytdlRestrictedGeneric',
  live: 'flow.error.ytdlLive',
  network: 'flow.error.ytdlNetwork',
  firewall: 'flow.error.ytdlFirewall',
  disk: 'flow.error.ytdlDiskFull',
  other: 'flow.error.ytdlFailed',
};

export function asFlowError(err: unknown, site: VideoSiteId): unknown {
  if (!(err instanceof YtdlError)) return err;
  return new FlowUserError(FAILURE_KEYS[err.category], { site: siteLabel(site) }, err.message);
}

function requestedQuality(raw: string | undefined): YtdlPick {
  const quality = parseQualityToken(raw ?? '');
  if (quality === 'best' || quality === 'mp3') return quality;
  if (quality && /^\d+$/.test(quality)) return Number(quality);
  throw new FlowUserError('flow.error.ytdlNoQuality', {}, 'No video quality was given (e.g. 720 or best)');
}

async function requireFreeSpace(dir: string, estimate: number | null): Promise<void> {
  if (estimate === null) return;
  const free = await freeDiskBytes(dir);
  if (free === null) return;
  const needed = Math.ceil(estimate * SPACE_FACTOR);
  if (free >= needed) return;
  throw new FlowUserError(
    'flow.error.ytdlDiskNeeded',
    { size: formatMegabytes(needed) },
    `Not enough disk space: about ${formatMegabytes(needed)} needed, ${formatMegabytes(free)} free`,
  );
}

function requireTools(site: VideoSiteId): void {
  const state = getYtdlToolsState();
  if (state.status !== 'ready' && state.status !== 'custom') {
    throw new FlowUserError('flow.error.ytdlToolsMissing', {}, 'The video download tools are not installed');
  }
  if (pausesForYtdlp(site) && siteChangedAt(state, site)) {
    throw new FlowUserError('flow.error.ytdlBroken', { site: siteLabel(site) }, `${siteLabel(site)} changed and yt-dlp has no fix yet`);
  }
}

const PROGRESS_INTERVAL_MS = 200;

function downloadProgressReporter(
  target: DownloadTarget,
  onProgress: ((progress: StepProgress) => void) | undefined,
  now: () => number = Date.now,
): { sample: (sample: YtdlProgressSample) => void; postprocess: () => void } | undefined {
  if (!onProgress) return undefined;
  const track = createYtdlProgress(target.kind === 'audio' ? null : target.sizeBytes, now);
  const kind = target.kind === 'audio' ? { kind: target.kind } : {};
  let lastAt = -Infinity;
  let lastPercent: number | null = null;
  let processing = false;
  return {
    sample: (sample) => {
      const p = track(sample);
      const at = now();
      if (processing || (p.percent === lastPercent && at - lastAt < PROGRESS_INTERVAL_MS)) return;
      lastAt = at;
      lastPercent = p.percent;
      onProgress({ phase: 'downloading', label: target.label, ...p, ...kind });
    },
    postprocess: () => {
      if (processing) return;
      processing = true;
      onProgress(phaseOnly('processing', target.label, null, target.kind));
    },
  };
}

interface DownloadTarget {
  kind: DownloadKind;
  label: string;
  sizeBytes: number | null;
  pick: YtdlPick;
  keyQuality: number;
  quality: string;
  lowAudio: boolean;
}

function videoTarget(
  quality: number | 'best',
  choices: readonly YtdlChoice[],
  allowed: readonly YtdlChoice[],
  access: YtdlAccess,
  limitBytes: SizeLimit,
): DownloadTarget {
  const choice = quality === 'best' ? (access.capped ? allowed : choices).at(-1) : choices.find((c) => c.quality === quality);
  if (!choice) {
    if (quality === 'best') throw overCapError(null, null, allowed, limitBytes);
    const available = qualityList(choices);
    const asked = `${quality}p`;
    throw new FlowUserError('flow.error.ytdlQualityMissing', { quality: asked, available }, `This video has no ${asked} (available: ${available})`);
  }
  if (access.capped && !allowed.includes(choice)) throw overCapError(choice.label, choice.sizeBytes, allowed, limitBytes);
  const lowAudio = choice.lowAudio === true;
  return {
    kind: 'video',
    label: choice.label,
    sizeBytes: choice.sizeBytes,
    pick: access.capped || lowAudio ? choice.quality : quality,
    keyQuality: choice.quality,
    quality: String(choice.quality),
    lowAudio,
  };
}

function audioTarget(
  durationS: number,
  destination: YtdlDestination,
  access: YtdlAccess,
  allowed: readonly YtdlChoice[],
  limitBytes: SizeLimit,
): DownloadTarget {
  const audio = mp3Choice(durationS, destination);
  if (access.capped && exceedsLimit(audio, limitBytes)) throw overCapError(audio.label, audio.sizeBytes, allowed, limitBytes);
  return {
    kind: 'audio', label: audio.label, sizeBytes: audio.sizeBytes, pick: 'mp3', keyQuality: audio.bitrateKbps, quality: 'mp3', lowAudio: false,
  };
}

interface DownloadedVideo {
  title: string;
  kind: DownloadKind;
  label: string;
  heading: string;
  quality: string;
  filePath: string;
  sizeBytes: number;
  savedLocally: boolean;
}

function readySummary(video: DownloadedVideo): string {
  return t(getLangCache(), 'ytdl.summary.ready', { title: video.title, size: formatMegabytes(video.sizeBytes) });
}

export function savedSummary(
  files: { filePath: string; sizeBytes: number },
  destination: YtdlDestination,
  showPath: boolean,
): string {
  const strings = getLangCache();
  const size = formatMegabytes(files.sizeBytes);
  const file = files.filePath.includes('`') ? files.filePath : `\`${files.filePath}\``;
  if (destination === 'local') {
    return showPath ? t(strings, 'ytdl.summary.saved', { size, file }) : t(strings, 'ytdl.summary.savedNoPath', { size });
  }
  const limit = formatLimit(chatSendLimitBytes(destination));
  if (destination === 'lineSelf') {
    return showPath
      ? t(strings, 'ytdl.summary.tooLargeLine', { size, limit, file })
      : t(strings, 'ytdl.summary.tooLargeLineNoPath', { size, limit });
  }
  const line = showPath
    ? t(strings, 'ytdl.summary.tooLarge', { size, limit, file })
    : t(strings, 'ytdl.summary.tooLargeNoPath', { size, limit });
  return largeUploadReady() ? line : `${line}\n${t(strings, 'ytdl.summary.largeUploadHint')}`;
}

function downloadEnvelope(video: DownloadedVideo, destination: YtdlDestination, access: YtdlAccess): string {
  const fileName = path.basename(video.filePath);
  const summary = video.savedLocally ? savedSummary(video, destination, access.showPath) : readySummary(video);
  return JSON.stringify({
    output: video.filePath,
    title: video.title,
    kind: video.kind,
    quality: video.quality,
    sizeMb: (video.sizeBytes / 1_000_000).toFixed(1),
    fileName,
    savedLocally: video.savedLocally ? '1' : '0',
    summary,
    caption: video.heading ? `${video.heading}\n${video.label} · ${formatMegabytes(video.sizeBytes)}` : video.title,
  });
}

async function reuseDownload(
  match: Pick<YtdlJobRecord, 'site' | 'videoId' | 'variant' | 'kind' | 'audio' | 'quality' | 'destination'>,
  folder: string,
  label: string,
): Promise<YtdlJobRecord | null> {
  const hit = await findYtdlJob({ ...match, folder }).catch(() => null);
  if (!hit) return null;
  sendLog(`♻️ [${label}] Reusing ${hit.record.filePath} (${formatMegabytes(hit.record.sizeBytes)}) — already downloaded`);
  return hit.record;
}

export async function execYoutubeDownload(
  config: Record<string, string>,
  signal?: AbortSignal,
  onProgress?: (progress: StepProgress) => void,
): Promise<string> {
  const ref = matchVideoRef(config.url ?? '');
  const site = ref && !isPlaylist(ref) ? ref.site : null;
  return countDownload(site, signal, () => youtubeDownload(config, signal, briefly(config, onProgress)));
}

async function youtubeDownload(
  config: Record<string, string>,
  signal: AbortSignal | undefined,
  onProgress: ((progress: StepProgress) => void) | undefined,
): Promise<string> {
  const asked = matchVideoRef(config.url ?? '');
  if (!asked) throw new FlowUserError('flow.error.ytdlNotYoutube', {}, 'The url is not a video link');
  if (isPlaylist(asked)) throw playlistRefused(asked.site);
  const language = subtitlesLanguage(parseQualityToken(config.quality ?? '') ?? '');
  if (language !== null) return subtitlesDownload(asked, language, config, signal, onProgress);
  if (videoIsWordsOnly(asked.site)) {
    const label = siteLabel(asked.site);
    throw new FlowUserError('flow.error.videoWordsOnly', { site: label }, `${label} gives a title's subtitles only; there is no video or sound to download`);
  }
  const requested = requestedQuality(config.quality);
  const quality: YtdlPick = videoIsAudioOnly(asked.site) ? 'mp3' : requested;
  requireTools(asked.site);
  const read = await readVideoCached(asked, config, signal, onProgress);
  let info = read.value;
  const { ref } = info;
  const label = siteLabel(ref.site);
  const destination = resolveYtdlDestination(config.destination, config.__triggerPlatform);
  const access = await ytdlAccessFor(config);
  const limit = downloadLimitBytes(access, destination);
  const choices = info.choices(destination, true, limit);
  const allowed = choicesWithinCap(choices, access, limit);
  const target = quality === 'mp3'
    ? audioTarget(info.durationS, destination, access, allowed, limit)
    : videoTarget(quality, choices, allowed, access, limit);
  const handedOver = (sizeBytes: number): boolean => isChatDestination(destination) && sizeBytes <= chatSendLimitBytes(destination);
  const sending = (sizeBytes: number): void => {
    onProgress?.(phaseOnly('sending', target.label, sizeBytes, target.kind));
  };
  const heading = destination === 'telegram'
    ? [info.title, [info.channel, formatDuration(info.durationS)].filter(Boolean).join(' · '), ref.url].filter(Boolean).join('\n')
    : '';
  const shown = { title: info.title, kind: target.kind, quality: target.quality, label: target.label, heading };

  const match = {
    site: ref.site, videoId: ref.id, variant: ref.variant ?? '', kind: target.kind,
    ...(target.lowAudio ? { audio: 'low' as const } : {}),
    quality: target.keyQuality, destination,
  };
  const reused = await reuseDownload(match, downloadsFolder(config.folder), label);
  if (reused) {
    if (overCap(reused.sizeBytes, access, limit)) throw overCapError(target.label, reused.sizeBytes, allowed, limit);
    const savedLocally = !handedOver(reused.sizeBytes);
    if (!savedLocally) sending(reused.sizeBytes);
    return downloadEnvelope({ ...reused, ...shown, savedLocally }, destination, access);
  }

  void cleanupYtdlJobs().catch(() => {});
  const jobDir = await createYtdlJobDir();
  await requireFreeSpace(jobDir, target.sizeBytes);
  const fetchLimit = await fetchLimitFor(jobDir, access.capped && limit !== null ? streamCapBytes(limit) : null);
  const smaller = target.kind === 'video' ? allowed.filter((c) => c.quality < target.keyQuality) : [];
  let keepJobDir = false;
  try {
    onProgress?.(phaseOnly('starting', target.label, target.sizeBytes, target.kind));
    const reporter = downloadProgressReporter(target, onProgress);
    const download = (details: VideoInfo) => downloadSiteVideo(ref, target.pick, destination, {
      info: details,
      jobDir,
      signal,
      onProgress: reporter?.sample,
      onPostprocess: reporter?.postprocess,
      onLog: sendLog,
      ...(target.lowAudio ? { lowAudio: true } : {}),
      ...(fetchLimit ? { fetchLimit } : {}),
    });
    const startedAt = Date.now();
    const result = await download(info).catch(async (err: unknown) => {
      if (!retriesWithFreshRead(err, read.cached, ref.site, signal)) throw err;
      forgetVideoRead(asked, config);
      sendLog(`♻️ [${label}] The download from a kept read failed (${err instanceof Error ? err.message : String(err)}) — reading the video again`);
      info = await readVideo(asked, config, signal, onProgress);
      return download(info);
    }).catch((err: unknown) => {
      if (!(err instanceof StreamTooLargeError)) throw asFlowError(err, ref.site);
      if (!err.disk) throw overCapError(target.label, err.receivedBytes, smaller, limit);
      throw new FlowUserError(FAILURE_KEYS.disk, { site: label }, `Stopped before filling the disk: ${err.message}`);
    });
    const elapsedMs = Date.now() - startedAt;
    if (overCap(result.sizeBytes, access, limit)) throw overCapError(target.label, result.sizeBytes, smaller, limit);
    const fileName = safeVideoFileName(info.title, path.extname(result.filePath), target.kind === 'video' ? target.label : '');
    const sent = handedOver(result.sizeBytes);

    const folder = downloadsFolder(config.folder);
    const finalPath = await saveIntoFolder(result.filePath, folder, fileName);
    sendLog(`💾 [${label}] Saved ${finalPath} (${formatMegabytes(result.sizeBytes)}, ${downloadSpeedText(result.sizeBytes, elapsedMs)})`);
    await removeJobContents(jobDir);
    const record: YtdlJobRecord = { ...match, anyDestination: true, filePath: finalPath, sizeBytes: result.sizeBytes, savedLocally: !sent };
    keepJobDir = await writeYtdlJobRecord(jobDir, record).then(() => true, () => false);
    if (sent) sending(result.sizeBytes);
    return downloadEnvelope({ ...record, ...shown }, destination, access);
  } finally {
    if (!keepJobDir) await removeYtdlJobDir(jobDir).catch(() => {});
  }
}

async function subtitlesDownload(
  asked: VideoRef,
  language: string,
  config: Record<string, string>,
  signal: AbortSignal | undefined,
  onProgress: ((progress: StepProgress) => void) | undefined,
): Promise<string> {
  const read = await readVideoCached(asked, config, signal, onProgress);
  let info = read.value;
  if (read.cached && !info.subtitles && !info.summaryNeedsSignIn && videoHasSubtitles(asked.site)) {
    forgetVideoRead(asked, config);
    sendLog(`♻️ [${siteLabel(asked.site)}] ${asked.id}: the kept read had no subtitles — reading the video again`);
    info = await readVideo(asked, config, signal, onProgress);
  }
  if (language && info.subtitles && info.subtitleLanguages === undefined) {
    const label = siteLabel(info.ref.site);
    throw new FlowUserError('flow.error.subtitlesLanguageNotOffered', { site: label, language }, `${label} subtitles cannot be picked by language (${language} was asked for)`);
  }
  const subtitles = await withReadingNotice(info.ref.site, onProgress, () => readVideoSubtitles(info, signal, language));
  const access = await ytdlAccessFor(config);
  return saveSubtitles(info, subtitles, {
    folder: downloadsFolder(config.folder),
    destination: resolveYtdlDestination(config.destination, config.__triggerPlatform),
    showPath: access.showPath,
  });
}

export function retriesWithFreshRead(err: unknown, cached: boolean, site: VideoSiteId, signal: AbortSignal | undefined): boolean {
  if (!cached || signal?.aborted || !VIDEO_SITES[site].download) return false;
  return !(err instanceof StreamTooLargeError) && !(err instanceof FlowUserError);
}

async function removeJobContents(jobDir: string): Promise<void> {
  const names = await fs.readdir(jobDir).catch(() => [] as string[]);
  await Promise.all(names.map((name) => fs.rm(path.join(jobDir, name), { recursive: true, force: true }).catch(() => {})));
}
