import { matchVideoRef, videoOpens, videoHasEpisodes, videoHasSubtitles, videoHasSummary, videoIsAudioOnly, videoIsWordsOnly, withoutShareTitle } from './linkSites/rows';
import { siteChangedAt } from './linkSites/siteChanged';
import type { SiteChangedMap } from './linkSites/siteChanged';
import type { LinkMatch, LinkSiteId, VideoRef, VideoSiteId } from './linkSites/types';
import type { FlowButton } from './types';
import { fillTemplate } from './fillTemplate';

export type { FlowButton };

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

export type YtdlQuality = string;

export type DownloadKind = 'video' | 'audio';

export type YtdlPick = number | 'best' | 'mp3';

export type YtdlInputHint = '' | 'ambiguous2k';

const NO_OP_WORDS = new Set(['split', '分段']);

const MIN_QUALITY = 144;
const MAX_QUALITY = 4320;

const QUALITY_ALIASES: Record<string, string> = {
  '4k': '2160',
  uhd: '2160',
  '8k': '4320',
  hd: '720',
  fhd: '1080',
  fullhd: '1080',
  qhd: '1440',
  best: 'best',
  max: 'best',
  '最高': 'best',
  '最高畫質': 'best',
  '最高画质': 'best',
  mp3: 'mp3',
  audio: 'mp3',
  '音訊': 'mp3',
  '音频': 'mp3',
  '音檔': 'mp3',
  summary: 'summary',
  sum: 'summary',
  '摘要': 'summary',
  '摘要重點': 'summary',
  '摘要重点': 'summary',
  '總結': 'summary',
  '总结': 'summary',
  srt: 'srt',
  subtitles: 'srt',
  subs: 'srt',
  '字幕': 'srt',
  '字幕檔': 'srt',
  '字幕文件': 'srt',
  download: 'download',
  '下載': 'download',
  '下载': 'download',
  open: 'open',
  '開啟': 'open',
  '打开': 'open',
  episodes: 'episodes',
  '選集': 'episodes',
  '选集': 'episodes',
};

const SUBTITLES_IN_LANGUAGE = /^([^:：]+)[:：]([a-z]{2,3}(?:-[a-z\d]{2,8}){0,3})$/;

export function subtitlesLanguage(quality: YtdlQuality): string | null {
  if (quality === 'srt') return '';
  return quality.startsWith('srt:') ? quality.slice(4) : null;
}

export const DOWNLOAD_MENU = 'download';

export const OPEN_TITLE = 'open';

const EPISODES_IN_SEASON = /^([^:：]+)[:：](\d{1,3})(?:[:：](\d{1,3}))?$/;

export interface EpisodesPick {
  season: number;
  page: number;
}

export function episodesWord(season: number, page = 0): string {
  if (page > 0) return `episodes:${season}:${page}`;
  return season > 0 ? `episodes:${season}` : 'episodes';
}

export function episodesPick(quality: YtdlQuality): EpisodesPick | null {
  const match = /^episodes(?::(\d+))?(?::(\d+))?$/.exec(quality);
  return match ? { season: Number(match[1] ?? 0), page: Number(match[2] ?? 0) } : null;
}

export function parseQualityToken(token: string): YtdlQuality | null {
  const word = token.trim().toLowerCase();
  if (!word) return null;
  const alias = QUALITY_ALIASES[word];
  if (alias) return alias;
  const subtitles = SUBTITLES_IN_LANGUAGE.exec(word);
  if (subtitles && QUALITY_ALIASES[subtitles[1]] === 'srt') return `srt:${subtitles[2]}`;
  const episodes = EPISODES_IN_SEASON.exec(word);
  if (episodes && QUALITY_ALIASES[episodes[1]] === 'episodes') return episodesWord(Number(episodes[2]), Number(episodes[3] ?? 0));
  const match = /^(\d{3,4})(?:p(?:\d{2})?)?$/.exec(word);
  if (!match) return null;
  const lines = Number(match[1]);
  if (lines < MIN_QUALITY || lines > MAX_QUALITY) return null;
  return String(lines);
}

export interface VideoInput {
  ref: VideoRef;
  quality: YtdlQuality;
  hint: YtdlInputHint;
}

function firstVideoToken(tokens: readonly string[]): { ref: VideoRef; index: number } | null {
  for (const [index, token] of tokens.entries()) {
    const ref = matchVideoRef(token);
    if (ref) return { ref, index };
  }
  return null;
}

export function parseVideoInput(raw: string): VideoInput | null {
  const tokens = withoutShareTitle(raw).split(/\s+/).filter(Boolean);
  const link = firstVideoToken(tokens);
  if (!link) return null;
  let quality = '';
  let hint: YtdlInputHint = '';
  for (const [index, token] of tokens.entries()) {
    if (index === link.index || NO_OP_WORDS.has(token.toLowerCase()) || quality) continue;
    if (token.toLowerCase() === '2k' && hasQualities(link.ref.site)) {
      hint = 'ambiguous2k';
      continue;
    }
    const word = parseQualityToken(token) ?? '';
    quality = offeredBy(link.ref.site, word) ? word : '';
  }
  if (!quality && !hint && link.ref.kind === 'music') quality = 'mp3';
  return { ref: link.ref, quality, hint };
}

function offeredBy(site: VideoSiteId, quality: YtdlQuality): boolean {
  if (quality === 'summary') return videoHasSummary(site);
  if (subtitlesLanguage(quality) !== null) return videoHasSubtitles(site);
  if (episodesPick(quality) !== null) return videoHasEpisodes(site);
  if (quality === OPEN_TITLE) return videoOpens(site);
  if (videoIsAudioOnly(site)) return quality === 'mp3';
  if (videoIsWordsOnly(site)) return quality === DOWNLOAD_MENU;
  return true;
}

function hasQualities(site: VideoSiteId): boolean {
  return !videoIsAudioOnly(site) && !videoIsWordsOnly(site);
}

function menuTakes(site: VideoSiteId, word: string): boolean {
  if (NO_OP_WORDS.has(word.toLowerCase())) return true;
  if (!isYtdlMenuWord(word)) return false;
  const quality = parseQualityToken(word);
  return quality === null ? hasQualities(site) : offeredBy(site, quality);
}

export function isVideoMenuMatch(match: LinkMatch | null): match is LinkMatch<VideoRef> {
  if (match?.ref.shape !== 'video') return false;
  const { site } = match.ref;
  return match.prompt.split(/\s+/).filter(Boolean).every((word) => menuTakes(site, word));
}

export function isYtdlMenuWord(token: string): boolean {
  const word = token.toLowerCase();
  return NO_OP_WORDS.has(word) || word === '2k' || parseQualityToken(token) !== null;
}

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

export const MAX_FLOW_BUTTONS = 12;
export const MAX_FLOW_BUTTON_LABEL = 64;

export function parseFlowButtons(text: string): FlowButton[] {
  const buttons: FlowButton[] = [];
  let gap = false;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      gap = buttons.length > 0;
      continue;
    }
    const bar = trimmed.indexOf('|');
    const label = (bar >= 0 ? trimmed.slice(0, bar) : trimmed).trim();
    const input = (bar >= 0 ? trimmed.slice(bar + 1) : trimmed).trim();
    if (!label || !input) continue;
    buttons.push({ label: Array.from(label).slice(0, MAX_FLOW_BUTTON_LABEL).join(''), input, ...(gap ? { rowStart: true } : {}) });
    gap = false;
    if (buttons.length >= MAX_FLOW_BUTTONS) break;
  }
  return buttons;
}

export function formatFlowButtons(buttons: readonly FlowButton[]): string {
  return buttons
    .map((b, i) => `${i > 0 && b.rowStart ? '\n' : ''}${b.label.replace(/\|/g, '/')} | ${b.input}`)
    .join('\n');
}

export function formatButtonImages(buttons: readonly FlowButton[]): string {
  return buttons.filter((b) => b.image).map((b) => `${b.input} | ${b.image}`).join('\n');
}

function valuesByInput(text: string | undefined): Map<string, string> {
  const byInput = new Map<string, string>();
  for (const line of (text ?? '').split(/\r?\n/)) {
    const bar = line.lastIndexOf(' | ');
    if (bar < 0) continue;
    const input = line.slice(0, bar).trim();
    const value = line.slice(bar + 3).trim();
    if (input && value) byInput.set(input, value);
  }
  return byInput;
}

export function withButtonImages(buttons: readonly FlowButton[], images: string | undefined): FlowButton[] {
  const byInput = valuesByInput(images);
  return buttons.map((button) => {
    const image = byInput.get(button.input);
    return image ? { ...button, image } : button;
  });
}

export function formatButtonLinks(buttons: readonly FlowButton[]): string {
  return buttons.filter((b) => b.url).map((b) => `${b.input} | ${b.url}`).join('\n');
}

export function withButtonLinks(buttons: readonly FlowButton[], links: string | undefined): FlowButton[] {
  const byInput = valuesByInput(links);
  return buttons.map((button) => {
    const url = byInput.get(button.input);
    return url && /^https:\/\/[^\s]+$/i.test(url) ? { ...button, url } : button;
  });
}

export interface YtdlMenuLabels {
  analyze?: string;
  subtitles?: string;
  subtitleLanguages?: ReadonlyArray<{ label: string; language: string }>;
  seriesButtons?: readonly FlowButton[];
  openButton?: FlowButton;
  size: string;
  sizeSavedOnly: string;
  unknownSize: string;
}

export function formatMegabytes(bytes: number): string {
  const mb = bytes / 1_000_000;
  return `${mb >= 10 ? Math.round(mb) : Math.max(0.1, Math.round(mb * 10) / 10)} MB`;
}

function sizeText(choice: Pick<YtdlChoice, 'sizeBytes'>, sendLimitBytes: SizeLimit, labels: YtdlMenuLabels): string {
  const size = choice.sizeBytes === null ? labels.unknownSize : formatMegabytes(choice.sizeBytes);
  const template = exceedsLimit(choice, sendLimitBytes) ? labels.sizeSavedOnly : labels.size;
  return fillTemplate(template, { size });
}

function sizedLabel(
  choice: Pick<YtdlChoice, 'label' | 'sizeBytes'>,
  sendLimitBytes: SizeLimit,
  labels: YtdlMenuLabels,
): string {
  return `${choice.label} · ${sizeText(choice, sendLimitBytes, labels)}`;
}

export function ytdlSizeList(
  choices: readonly YtdlChoice[],
  audio: YtdlAudioChoice | null,
  sendLimitBytes: SizeLimit,
  labels: YtdlMenuLabels,
): string {
  const items: ReadonlyArray<Pick<YtdlChoice, 'label' | 'sizeBytes'>> = audio ? [...choices, audio] : choices;
  return items.map((c) => `${c.label} ${sizeText(c, sendLimitBytes, labels)}`).join(', ');
}

export function buildYtdlButtons(
  url: string,
  choices: readonly YtdlChoice[],
  sendLimitBytes: SizeLimit,
  labels: YtdlMenuLabels,
  downloadReady: boolean,
  audio: YtdlAudioChoice | null = null,
  compact = false,
): FlowButton[] {
  const head: FlowButton[] = labels.analyze === undefined ? [] : [{ label: labels.analyze, input: `${url} summary` }];
  const series = [...(labels.openButton ? [labels.openButton] : []), ...(labels.seriesButtons ?? [])];
  const room = MAX_FLOW_BUTTONS - head.length - series.length;
  const last = subtitleButtons(url, labels, room);
  if (!downloadReady) return startsGroups(compact, head, last, series);
  if (compact) {
    const actions: FlowButton[] = [...(audio ? [{ label: audio.label, input: `${url} mp3` }] : []), ...last];
    const qualities = choices
      .slice(0, Math.max(0, room - actions.length))
      .map((choice): FlowButton => ({ label: choice.label, input: `${url} ${choice.quality}` }));
    return startsGroups(true, head, actions, qualities, series);
  }
  const buttons: FlowButton[] = [];
  for (const choice of choices) {
    buttons.push({ label: sizedLabel(choice, sendLimitBytes, labels), input: `${url} ${choice.quality}` });
  }
  const tail: FlowButton[] = audio ? [{ label: sizedLabel(audio, sendLimitBytes, labels), input: `${url} mp3` }, ...last] : last;
  return [...head, ...buttons.slice(0, Math.max(0, room - tail.length)), ...tail, ...series];
}

function subtitleButtons(url: string, labels: YtdlMenuLabels, room: number): FlowButton[] {
  if (labels.subtitleLanguages && labels.subtitleLanguages.length > 0) {
    return labels.subtitleLanguages.slice(0, Math.max(0, room)).map(({ label, language }) => ({ label, input: `${url} srt:${language}` }));
  }
  return labels.subtitles === undefined ? [] : [{ label: labels.subtitles, input: `${url} srt` }];
}

export function startsGroups(compact: boolean, ...groups: FlowButton[][]): FlowButton[] {
  const out: FlowButton[] = [];
  for (const group of groups) {
    group.forEach((button, i) => out.push(compact && i === 0 && out.length > 0 ? { ...button, rowStart: true } : button));
  }
  return out;
}

export function buildVideoEntryButtons(url: string, labels: { analyze?: string; download?: string }): FlowButton[] {
  return [
    ...(labels.analyze === undefined ? [] : [{ label: labels.analyze, input: `${url} summary` }]),
    ...(labels.download === undefined ? [] : [{ label: labels.download, input: `${url} ${DOWNLOAD_MENU}` }]),
  ];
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
