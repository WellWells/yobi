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
  DOWNLOAD_MENU,
  OPEN_TITLE,
  formatButtonLinks,
  buildVideoEntryButtons,
  episodesPick,
  buildYtdlButtons,
  createYtdlProgress,
  exceedsLimit,
  formatDuration,
  formatFlowButtons,
  formatLimit,
  formatMegabytes,
  isChatDestination,
  mp3Choice,
  parseQualityToken,
  parseVideoInput,
  previewQuality,
  safeVideoFileName,
  subtitlesLanguage,
  ytdlDownloadReady,
  ytdlSizeList,
} from '../../../shared/ytdl';
import type {
  DownloadKind, SizeLimit, YtdlChoice, YtdlDestination, YtdlFailureCategory, YtdlMenuLabels, YtdlPick, YtdlProgressSample,
} from '../../../shared/ytdl';
import { isSearchLink, matchVideoRef, siteLabel, videoOpens, videoHasSubtitles, videoHasSummary, videoIsAudioOnly, videoIsWordsOnly } from '../../../shared/linkSites/rows';
import { siteChangedAt } from '../../../shared/linkSites/siteChanged';
import type { StepProgress } from '../../../shared/stepProgress';
import { SPACE_FACTOR, fetchLimitFor, freeDiskBytes, streamCapBytes } from '../../downloader/fetchLimits';
import { StreamTooLargeError } from '../../downloader/streamTypes';
import { ReadCache, readThrough, type CachedRead } from '../../downloader/readCache';
import { countDownload, countDownloadFailure } from '../../downloader/usage';
import { downloadSpeedText } from '../../downloader/downloadSpeed';
import { FlowUserError } from '../userError';
import { downloadsFolder } from './fileOps';
import { readAccessOf } from './readAccess';
import { saveIntoFolder } from './savedDownloads';
import { VIDEO_SITES, downloadSiteVideo, pausesForYtdlp, videoPageHeldBack } from './videoSites';
import type { VideoInfo } from './videoSites';
import { PLAYLIST_KIND } from '../../../shared/linkSites/types';
import type { VideoRef, VideoSiteId } from '../../../shared/linkSites/types';
import { chatSendLimitBytes, choicesWithinCap, downloadLimitBytes, menuChoicesWithinCap, overCap, ytdlAccessFor } from './ytdlAccess';
import { parseBotPlatform } from '../../../shared/types';
import type { YtdlAccess } from './ytdlAccess';
import { readVideoSubtitles, saveSubtitles } from './ytdlSubtitles';
import { episodesMenu, seriesNavButtons } from './videoEpisodesMenu';
import { searchHandover, searchMenu, searchTurnedDown } from './videoSearchMenu';
import type { FlowButton } from '../../../shared/types';

export function resolveYtdlDestination(raw: string | undefined, triggerPlatform: string | undefined): YtdlDestination {
  const choice = (raw ?? '').trim().toLowerCase();
  if (choice === 'telegram' || choice === 'local') return choice;
  const platform = parseBotPlatform(triggerPlatform);
  return platform === 'telegram' || platform === 'lineSelf' ? platform : 'local';
}

function failedEnvelope(): string {
  return JSON.stringify({
    output: '', url: '', videoId: '', title: '', channel: '', duration: '', image: '', quality: '',
    download: '', buttons: '', buttonLinks: '', available: '', downloadReady: '0', notice: '', isFailed: '1',
  });
}

export const READING_NOTICE_MS = 3_000;

async function readVideo(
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

async function readVideoCached(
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

function forgetVideoRead(ref: VideoRef, config: Readonly<Record<string, string>>): void {
  videoReads.delete(videoReadKey(ref, readAccessOf(config).signIn));
}

function isPlaylist(ref: VideoRef | undefined): boolean {
  return ref?.kind === PLAYLIST_KIND;
}

function playlistRefused(site: VideoSiteId): FlowUserError {
  const label = siteLabel(site);
  return new FlowUserError('flow.error.videoPlaylist', { site: label }, `The link is a ${label} playlist; downloads take one video at a time`);
}

async function withReadingNotice<T>(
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

function qualityList(choices: readonly YtdlChoice[]): string {
  return choices.map((c) => c.label).join(', ');
}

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

function downloadsPaused(site: VideoSiteId): boolean {
  return pausesForYtdlp(site) && Boolean(siteChangedAt(getYtdlToolsState(), site));
}

function menuNotice(
  site: VideoSiteId,
  offers: { summary: boolean; subtitles: boolean; needsSignIn: boolean; fromViewers: boolean },
  downloadReady: boolean,
  hint: string,
  hiddenOverCap: SizeLimit,
  scope: { inList: boolean; part?: VideoInfo['part'] },
): string {
  const strings = getLangCache();
  const lines: string[] = [];
  if (scope.inList) lines.push(t(strings, 'ytdl.notice.playlistOne'));
  if (scope.part) lines.push(t(strings, 'ytdl.notice.part', { part: String(scope.part.index), total: String(scope.part.total) }));
  if (hint === 'ambiguous2k') lines.push(t(strings, 'ytdl.notice.ambiguous2k'));
  if (offers.needsSignIn) lines.push(t(strings, 'ytdl.notice.summaryNeedsSignIn', { site: siteLabel(site) }));
  if (offers.fromViewers) lines.push(t(strings, 'ytdl.notice.summaryFromViewers'));
  if (downloadReady && hiddenOverCap !== null) lines.push(t(strings, 'ytdl.notice.overCap', { limit: formatLimit(hiddenOverCap) }));
  if (!downloadReady) {
    lines.push(downloadsPaused(site)
      ? t(strings, 'ytdl.notice.youtubeChanged', { site: siteLabel(site) })
      : t(strings, 'ytdl.notice.toolsMissing'));
    if (offers.summary) {
      lines.push(t(strings, offers.subtitles ? 'ytdl.notice.summaryAndSubtitlesStillWork' : 'ytdl.notice.summaryStillWorks'));
    } else if (offers.subtitles) {
      lines.push(t(strings, 'ytdl.notice.subtitlesStillWork'));
    }
  }
  return lines.join('\n');
}

export async function execYoutubeInfo(
  config: Record<string, string>,
  signal?: AbortSignal,
  onProgress?: (progress: StepProgress) => void,
): Promise<string> {
  const failSoft = config.emitFailFlag === 'true';
  try {
    return await youtubeInfo(config, signal, briefly(config, onProgress));
  } catch (err) {
    const ref = parseVideoInput(config.input ?? '')?.ref;
    const site = ref?.site;
    if (!isPlaylist(ref) && !isSearchLink(ref)) countDownloadFailure(site, err, signal);
    if (!failSoft || signal?.aborted) throw err;
    sendLog(`⚠️ [${site ? siteLabel(site) : 'Video'}] ${err instanceof Error ? err.message : String(err)}`);
    return failedEnvelope();
  }
}

async function youtubeInfo(
  config: Record<string, string>,
  signal: AbortSignal | undefined,
  onProgress: ((progress: StepProgress) => void) | undefined,
): Promise<string> {
  const input = parseVideoInput(config.input ?? '');
  if (!input) {
    throw new FlowUserError('flow.error.ytdlNotYoutube', {}, 'The input has no video link');
  }
  if (isSearchLink(input.ref)) return searchAnswer(input.ref, config, signal, onProgress);
  if (input.quality === OPEN_TITLE) return openAnswer(input.ref, config);
  const info = await readVideo(input.ref, config, signal, onProgress, !input.quality || input.quality === 'summary');
  const site = info.ref.site;
  const url = info.ref.url;
  const compact = config.__triggerPlatform === 'telegram' || config.__triggerPlatform === 'line';
  const episodes = episodesPick(input.quality);
  if (episodes && info.series) return episodesAnswer(info, input.quality, episodesMenu(url, info.series, episodes, compact));
  const destination = resolveYtdlDestination(config.destination, config.__triggerPlatform);
  const access = await ytdlAccessFor(config);
  const limit = downloadLimitBytes(access, destination);
  const allChoices = info.choices(destination, true, limit);
  const choices = menuChoicesWithinCap(info.choices(destination, false, limit), allChoices, access, limit);
  const mp3 = mp3Choice(info.durationS, destination);
  const wordsOnly = videoIsWordsOnly(site);
  const silent = info.noSound === true;
  const audio = wordsOnly || silent || (access.capped && exceedsLimit(mp3, limit)) ? null : mp3;
  const downloadReady = wordsOnly || ytdlDownloadReady(getYtdlToolsState(), site, pausesForYtdlp(site));
  const strings = getLangCache();
  const duration = formatDuration(info.durationS);
  const summary = videoHasSummary(site) && info.summary;
  const subtitles = videoHasSubtitles(site) && info.subtitles !== undefined;
  const languages = subtitles ? info.subtitleLanguages ?? [] : [];
  const preview = !input.quality && access.preview && isChatDestination(destination) && downloadReady && !videoIsAudioOnly(site)
    ? previewQuality(allChoices, info.durationS, limit)
    : null;
  const menu = menuStage(input.quality, info.partial === true);
  const labels: YtdlMenuLabels = {
    ...(summary && menu === 'full' ? { analyze: t(strings, 'ytdl.menu.analyze') } : {}),
    ...(subtitles ? { subtitles: t(strings, compact ? 'ytdl.menu.subtitlesShort' : 'ytdl.menu.subtitles') } : {}),
    ...(languages.length > 0
      ? {
        subtitleLanguages: languages.slice(0, SUBTITLE_LANGUAGE_BUTTONS)
          .map(({ language, name }) => ({ language, label: t(strings, 'ytdl.menu.subtitlesIn', { language: name }) })),
      }
      : {}),
    ...(menu === 'full' && info.series ? { seriesButtons: seriesNavButtons(url, info.series) } : {}),
    ...(menu === 'full' && videoOpens(site)
      ? { openButton: { label: t(strings, 'ytdl.menu.open', { site: siteLabel(site) }), input: `${url} ${OPEN_TITLE}`, url } }
      : {}),
    size: t(strings, 'ytdl.menu.size'),
    sizeSavedOnly: t(strings, 'ytdl.menu.sizeSavedOnly'),
    unknownSize: t(strings, 'ytdl.menu.unknownSize'),
  };
  const downloads = downloadReady || subtitles;
  const buttons = menu === 'entry'
    ? buildVideoEntryButtons(url, {
      ...(summary ? { analyze: t(strings, 'ytdl.menu.analyze') } : {}),
      ...(downloads ? { download: t(strings, 'ytdl.menu.download') } : {}),
    })
    : buildYtdlButtons(url, choices, limit, labels, downloadReady, audio, compact);
  const sizedAudio = downloadReady ? audio : null;
  const qualityLine = menu === 'entry'
    ? ''
    : compact
      ? (choices.length > 0 || sizedAudio ? t(strings, 'ytdl.info.sizes', { list: ytdlSizeList(choices, sizedAudio, limit, labels) }) : '')
      : (choices.length > 0 ? t(strings, 'ytdl.info.qualities', { list: qualityList(choices) }) : '');
  const byline = [info.channel, duration].filter(Boolean).join(' · ');
  const languageLine = menu === 'entry' || languages.length === 0
    ? ''
    : t(strings, 'ytdl.info.subtitleLanguages', {
      list: languages.map(({ language, name }) => `${name} ${language}`).join(', '),
      example: `srt:${languages.at(-1)?.language ?? ''}`,
    });
  const needsSignIn = !input.quality && videoHasSummary(site) && info.summaryNeedsSignIn === true;
  const fromViewers = !input.quality && summary && info.summaryFromViewers === true;
  const hidden = choicesWithinCap(allChoices, access, limit).length < allChoices.length || (audio === null && !wordsOnly && !silent);
  const notice = menuNotice(
    site, { summary: summary && menu !== 'download', subtitles, needsSignIn, fromViewers }, downloadReady, input.hint,
    hidden && menu !== 'entry' ? limit : null,
    { inList: input.ref.inList === true, part: info.part },
  );
  const text = [
    info.title,
    byline,
    qualityLine,
    languageLine,
    notice,
  ].filter(Boolean).join('\n');
  const replaceLink = !input.quality && config.__triggerPlatform === 'telegram';
  const link = replaceLink ? url : '';
  const previewLabel = preview === null ? '' : allChoices.find((c) => c.quality === preview)?.label ?? `${preview}p`;
  const previewCaption = preview === null
    ? ''
    : [info.title, byline, link, t(strings, 'ytdl.preview.caption', { quality: previewLabel }), qualityLine, notice].filter(Boolean).join('\n');
  const botText = [info.title, byline, link, qualityLine, languageLine, notice].filter(Boolean).join('\n');
  const pickButtons = menu === '' && config.__triggerPlatform === 'telegram'
    ? buildYtdlButtons(url, [], limit, { ...labels, ...(summary ? { analyze: t(strings, 'ytdl.menu.analyze') } : {}) }, downloadReady, audio, compact)
    : [];
  const cover = config.cover === 'true' && !input.quality ? (await VIDEO_SITES[site].chatCover?.(info)) ?? '' : '';
  return JSON.stringify({
    output: text,
    chatMedia: cover,
    url,
    videoId: info.ref.id,
    title: info.title,
    channel: info.channel,
    duration,
    image: info.cover,
    menuImage: input.quality ? '' : info.cover,
    quality: input.quality,
    pick: menu ? '' : input.quality,
    download: menu || input.quality === 'summary' ? '' : input.quality,
    preview: preview === null ? '' : String(preview),
    previewCaption,
    botText,
    replaceLink: replaceLink ? '1' : '',
    replaceList: '',
    buttons: formatFlowButtons(buttons),
    buttonLinks: formatButtonLinks(buttons),
    pickButtons: formatFlowButtons(pickButtons),
    available: choices.map((c) => String(c.quality)).join(','),
    downloadReady: downloadReady ? '1' : '0',
    toolsMissing: !downloadReady && !downloadsPaused(site) ? '1' : '',
    notice,
    isFailed: '0',
  });
}

interface PlainAnswerDetails {
  title: string;
  channel: string;
  duration: string;
  image: string;
  toAgent?: string;
  replaceList?: string;
}

function plainAnswer(ref: VideoRef, quality: string, text: string, buttons: readonly FlowButton[], details: PlainAnswerDetails): string {
  return JSON.stringify({
    output: text, chatMedia: '', url: ref.url, videoId: ref.id, replaceList: '', ...details, menuImage: '', quality, pick: '', download: '',
    preview: '', previewCaption: '', botText: text, replaceLink: '', buttons: formatFlowButtons(buttons), buttonLinks: '', pickButtons: '',
    available: '', downloadReady: '1', notice: '', isFailed: '0',
  });
}

function episodesAnswer(info: VideoInfo, quality: string, menu: { text: string; buttons: FlowButton[] }): string {
  return plainAnswer(info.ref, quality, menu.text, menu.buttons, {
    title: info.title, channel: info.channel, duration: formatDuration(info.durationS), image: info.cover,
  });
}

async function searchAnswer(
  ref: VideoRef,
  config: Readonly<Record<string, string>>,
  signal: AbortSignal | undefined,
  onProgress: ((progress: StepProgress) => void) | undefined,
): Promise<string> {
  const { search, searchList } = VIDEO_SITES[ref.site];
  const { signIn, interactive } = readAccessOf(config);
  if (searchList) {
    const plain = config.__triggerPlatform === 'line' || config.__triggerPlatform === 'lineSelf';
    const list = searchTurnedDown(ref)
      ? null
      : await withReadingNotice(ref.site, onProgress, () => searchList(ref, plain, signal, { signIn, interactive }));
    const { text, buttons } = list ?? searchMenu(ref, [], false);
    return plainAnswer(ref, '', text, buttons, {
      title: '', channel: '', duration: '', image: '', replaceList: list ? '1' : '', toAgent: list ? '' : searchHandover(ref, config.input ?? ''),
    });
  }
  if (!search) throw new FlowUserError('flow.error.ytdlNotYoutube', {}, `${siteLabel(ref.site)} has no search to read`);
  const found = searchTurnedDown(ref)
    ? []
    : await withReadingNotice(ref.site, onProgress, () => search(ref, signal, { signIn }));
  const compact = config.__triggerPlatform === 'telegram' || config.__triggerPlatform === 'line';
  const menu = searchMenu(ref, found, compact);
  return plainAnswer(ref, '', menu.text, menu.buttons, {
    title: '', channel: '', duration: '', image: '', toAgent: found.length > 0 ? '' : searchHandover(ref, config.input ?? ''),
  });
}

async function openAnswer(ref: VideoRef, config: Readonly<Record<string, string>>): Promise<string> {
  const open = VIDEO_SITES[ref.site].open;
  const site = siteLabel(ref.site);
  const text = open && readAccessOf(config).interactive
    ? t(getLangCache(), 'ytdl.open.opened', { site, browser: await open(ref) })
    : ref.url;
  return plainAnswer(ref, OPEN_TITLE, text, [], { title: '', channel: '', duration: '', image: '' });
}

const SUBTITLE_LANGUAGE_BUTTONS = 8;

function menuStage(quality: string, partial: boolean): '' | 'entry' | 'full' | 'download' {
  if (quality === DOWNLOAD_MENU) return 'download';
  if (episodesPick(quality)) return partial ? 'entry' : 'full';
  if (quality) return '';
  return partial ? 'entry' : 'full';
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

function phaseOnly(phase: StepProgress['phase'], label: string, sizeBytes: number | null = null, kind: DownloadKind = 'video'): StepProgress {
  return {
    phase, label, percent: null, downloadedBytes: 0, totalBytes: sizeBytes, bytesPerSecond: null, etaSeconds: null,
    ...(kind === 'audio' ? { kind } : {}),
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

function briefly(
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

