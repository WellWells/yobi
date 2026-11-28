import { matchVideoRef, videoOpens, videoHasEpisodes, videoHasSubtitles, videoHasSummary, videoIsAudioOnly, videoIsWordsOnly, withoutShareTitle } from './linkSites/rows';
import { siteChangedAt } from './linkSites/siteChanged';
import type { SiteChangedMap } from './linkSites/siteChanged';
import type { LinkMatch, LinkSiteId, VideoRef, VideoSiteId } from './linkSites/types';
import type { FlowButton } from './types';
import { fillTemplate } from './fillTemplate';

export type { FlowButton };

/**
 * Telegram's cloud Bot API takes uploads up to 50 MB (sendVideo and sendDocument alike). Kept a
 * little under it so an MB/MiB mix-up or the multipart overhead never decides the outcome.
 */
export const TELEGRAM_UPLOAD_LIMIT_BYTES = 49_000_000;

/**
 * What LINE PC is sent of a download. LINE sends a video up to 200 MiB as a video (a larger one
 * goes as a plain file, which a phone does not play in the chat); kept a little under it, as
 * Telegram's is, so it reads "200 MB" and an MB/MiB mix-up never decides the outcome.
 */
export const LINE_VIDEO_SEND_BYTES = 200_000_000;

/** Telegram's own limit on one album. */
export const TELEGRAM_ALBUM_MAX = 10;

/**
 * A size limit as people say it: the Bot API's upload limit is "50 MB" (the constant sits a little
 * under it), a limit of a gigabyte or more in GB ("2 GB" for Telegram's 2000 MiB), anything else
 * as `formatMegabytes` writes it ("100 MB").
 */
export function formatLimit(bytes: number): string {
  if (bytes === TELEGRAM_UPLOAD_LIMIT_BYTES) return '50 MB';
  if (bytes >= 1_000_000_000) return `${Math.round((bytes / 2 ** 30) * 10) / 10} GB`;
  return formatMegabytes(bytes);
}

/**
 * Where a download goes: a chat the bot step sends it to (Telegram, LINE PC), or this computer
 * only. LINE's Messaging API and the other bots save it on the computer: they get `local`.
 */
export type YtdlDestination = 'telegram' | 'lineSelf' | 'local';

/** A chat the file is sent to: it gets what a phone plays (H.264 with AAC, merged into MP4). */
export function isChatDestination(destination: YtdlDestination): destination is 'telegram' | 'lineSelf' {
  return destination !== 'local';
}

/**
 * `''` = not given (show the menu), `download` (the download menu: the qualities, the MP3 and the
 * subtitles), `summary`, `srt` (the subtitles), `best`, `mp3` (the sound alone), or a quality
 * number such as `720`.
 */
export type YtdlQuality = string;

/** What a download hands over: the video, or its sound alone as an MP3 (the menu's MP3 button). */
export type DownloadKind = 'video' | 'audio';

/** What a site's yt-dlp options are built for: a quality the menu offered, `best`, or the MP3. */
export type YtdlPick = number | 'best' | 'mp3';

export type YtdlInputHint = '' | 'ambiguous2k';

/**
 * Menu words that are read as nothing, so a message or button carrying them still gets the menu
 * rather than the agent.
 */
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

/**
 * A subtitles word naming its language, as a menu's language button writes it: `srt:ko`,
 * `srt:zh-hant` (a BCP 47 tag, any case; a full-width colon is read too).
 */
const SUBTITLES_IN_LANGUAGE = /^([^:：]+)[:：]([a-z]{2,3}(?:-[a-z\d]{2,8}){0,3})$/;

/**
 * The language a subtitles pick asks for: "" for the subtitles with no language named (`srt`: the
 * site's own choice), the tag in lower case for `srt:<tag>`, null when the quality is no subtitles
 * pick at all.
 */
export function subtitlesLanguage(quality: YtdlQuality): string | null {
  if (quality === 'srt') return '';
  return quality.startsWith('srt:') ? quality.slice(4) : null;
}

/** The word a menu's "download" button carries: it brings the download menu, not a file. */
export const DOWNLOAD_MENU = 'download';

/**
 * The word of a menu's "open" button (Netflix): the title is opened to watch — at the computer in
 * Yobi's browser for the site, in a bot chat as its link, which a phone hands to the site's app.
 */
export const OPEN_TITLE = 'open';

/**
 * An episodes word naming a season and a page, as a series' list buttons write it: `episodes:2`,
 * `episodes:2:3` (any of the episodes words; a full-width colon is read too).
 */
const EPISODES_IN_SEASON = /^([^:：]+)[:：](\d{1,3})(?:[:：](\d{1,3}))?$/;

/** What an episodes word asks for (`episodesPick`). */
export interface EpisodesPick {
  /** 0 = the list of seasons; else that season, 1 being the first in the series' list. */
  season: number;
  /** 0 = not named (a season opens on the page holding the episode read, else its first); else that page. */
  page: number;
}

/**
 * The word for a series' list (Netflix): `episodes` (the seasons, or the episodes of a series
 * with one season), `episodes:<season>`, `episodes:<season>:<page>`.
 */
export function episodesWord(season: number, page = 0): string {
  if (page > 0) return `episodes:${season}:${page}`;
  return season > 0 ? `episodes:${season}` : 'episodes';
}

/** The list an episodes word asks for; null when the quality is no episodes word. */
export function episodesPick(quality: YtdlQuality): EpisodesPick | null {
  const match = /^episodes(?::(\d+))?(?::(\d+))?$/.exec(quality);
  return match ? { season: Number(match[1] ?? 0), page: Number(match[2] ?? 0) } : null;
}

/**
 * One quality word: an alias, or a number of lines with an optional `p` and frame rate
 * (`1080`, `1080p`, `1080p60`). `null` when the word is not a quality at all.
 */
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

/** What the video menu reads from its input: the video and the words beside it. */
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

/**
 * Reads what followed `/ytdl`: the first link a video row takes plus, optionally, a quality,
 * "mp3", "summary" or the subtitles (the last two only where the site's menu has them). Words that
 * are none of these are ignored, so the menu appears instead of a guess; a site's share title
 * before its link is never read for one (a title with "720p" in it is no quality). A YouTube Music
 * link with no word of its own is the MP3 (its row marks it `music`). `null` when there is no
 * video link at all.
 */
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

/**
 * Whether `site`'s menu takes the quality: "summary" and the subtitles only where its row offers
 * them; a site with sound only (SoundCloud) takes the MP3 alone — its menu is all download.
 */
function offeredBy(site: VideoSiteId, quality: YtdlQuality): boolean {
  if (quality === 'summary') return videoHasSummary(site);
  if (subtitlesLanguage(quality) !== null) return videoHasSubtitles(site);
  if (episodesPick(quality) !== null) return videoHasEpisodes(site);
  if (quality === OPEN_TITLE) return videoOpens(site);
  if (videoIsAudioOnly(site)) return quality === 'mp3';
  // A site with a video's words only has a menu to ask for again, and nothing to download.
  if (videoIsWordsOnly(site)) return quality === DOWNLOAD_MENU;
  return true;
}

/** Whether `site`'s menu lists qualities at all: not a site with sound only, nor one with words only. */
function hasQualities(site: VideoSiteId): boolean {
  return !videoIsAudioOnly(site) && !videoIsWordsOnly(site);
}

/** One word beside a link of `site` that its menu reads: a no-op word ("split"), or a quality the site offers. */
function menuTakes(site: VideoSiteId, word: string): boolean {
  if (NO_OP_WORDS.has(word.toLowerCase())) return true;
  if (!isYtdlMenuWord(word)) return false;
  const quality = parseQualityToken(word);
  // `2k`, the ambiguous quality: a site with sound only has no use for it.
  return quality === null ? hasQualities(site) : offeredBy(site, quality);
}

/**
 * Whether a link found in a message is the video menu's: a video link alone or with only the
 * menu's own words (a quality, "summary" and the subtitles where the site's menu has them,
 * "split"; for a site with sound only, the MP3 words and "split" alone). Any other word beside it, a second link included, makes the message a question for the
 * agent. The routers in `linkSites/registry.ts` decide by this.
 */
export function isVideoMenuMatch(match: LinkMatch | null): match is LinkMatch<VideoRef> {
  if (match?.ref.shape !== 'video') return false;
  const { site } = match.ref;
  return match.prompt.split(/\s+/).filter(Boolean).every((word) => menuTakes(site, word));
}

/** One of the menu's own words beside a video link: a quality, "mp3", "summary", the subtitles, "download", "episodes", "split" or the ambiguous `2k`. */
export function isYtdlMenuWord(token: string): boolean {
  const word = token.toLowerCase();
  return NO_OP_WORDS.has(word) || word === '2k' || parseQualityToken(token) !== null;
}

/** One entry of `streamingData.adaptiveFormats` / `formats` in YouTube's player response. */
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
  /** The quality number buttons and `youtube_download` use, from YouTube's own label (`1080`). */
  quality: number;
  /** `1080p`, or `1080p60` when the best format at this quality runs above 30 fps. */
  label: string;
  /** Estimated video + audio bytes; `null` when YouTube did not say. */
  sizeBytes: number | null;
  /** Taller than wide (a Short). */
  portrait: boolean;
  /** Plays inline in Telegram: H.264 video with AAC audio exists at this quality. */
  telegramPlayable: boolean;
  /**
   * Telegram only: over the limit with the best stereo AAC but not with the low one
   * (`LOW_AAC_MAX_KBPS`), so `sizeBytes` is with the low one and the download asks for it.
   * Absent everywhere else.
   */
  lowAudio?: true;
}

/**
 * The low AAC a Telegram download takes when the best one alone pushes the file over the limit:
 * AAC at or under this bitrate (YouTube's itag 139 ≈ 49 kbps, bilibili's 30216 ≈ 66 kbps; the
 * next ones up are ~129 and ~100–130 kbps). yt-dlp's `[abr<=N]` filter and the estimate both use it.
 */
export const LOW_AAC_MAX_KBPS = 80;

/** YouTube's low AAC (itag 139) when the watch page does not list it: 4.91 MiB over 844 s ≈ 48.8 kbps. */
export const LOW_AAC_ESTIMATE_KBPS = 49;

/** `durationS` of the low AAC at `LOW_AAC_ESTIMATE_KBPS`; null without a length. */
export function lowAacEstimateBytes(durationS: number): number | null {
  return Number.isFinite(durationS) && durationS > 0 ? Math.round((durationS * LOW_AAC_ESTIMATE_KBPS * 1_000) / 8) : null;
}

/**
 * The largest file a download may be for the person and the place it goes, in bytes; null = none
 * (this computer). The download skills work it out (`ytdlAccess.ts`: the owner's cap without the
 * admin right, and what the chat takes right now); left out, it is the Bot API's own upload limit.
 */
export type SizeLimit = number | null;

/**
 * `choice` as a download to `destination` gets it: for Telegram, a quality over `limitBytes` whose
 * size with the low AAC (`lowAudioSizeBytes`, video included) fits is that size and marked
 * `lowAudio`; anything else — a quality that fits, one that fits with neither, the computer — as it is.
 */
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

/**
 * Stereo AAC — what a Telegram download asks yt-dlp for. Left to itself yt-dlp ranks more channels
 * higher and picks a 5.1 track three times the size that phones play as stereo anyway.
 */
function isStereoAac(format: YtFormat): boolean {
  return /codecs="?mp4a/i.test(format.mimeType ?? '') && (format.audioChannels ?? 2) <= 2;
}

/** `1080p60 HDR` → 1080. Falls back to the shorter side when YouTube gives no label. */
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

/**
 * The low AAC a Telegram download would get, in bytes: the largest stereo AAC at or under
 * `LOW_AAC_MAX_KBPS` the page lists (what yt-dlp's `ba` among them picks), else estimated from
 * the length — the watch page often leaves itag 139 out although yt-dlp gets it.
 */
function lowAacBytes(aac: readonly YtFormat[], durationS: number): number | null {
  const low = largest(aac.filter((f) => (f.bitrate ?? Infinity) <= LOW_AAC_MAX_KBPS * 1_000 && lengthOf(f) !== null));
  return low ? lengthOf(low) : lowAacEstimateBytes(durationS);
}

/**
 * The qualities a video offers, smallest first, each with a size estimate for what the download
 * will most likely pick for `destination` (`withLowAudio` against `limitBytes` for Telegram;
 * `durationS` estimates the low AAC when none is listed). Under 360p is listed only when nothing
 * larger exists.
 */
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
    // Every destination downloads the same file — H.264 + stereo AAC first, so it plays on an
    // iPhone or anywhere; a quality with no H.264 (1440p and up) its largest
    // format — so every menu prices that one: the computer's and a chat's sizes agree.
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
    // Only the H.264 + AAC download can swap its sound for the low AAC.
    const lowSize = telegramPlayable && videoBytes !== null && lowAudio !== null ? videoBytes + lowAudio : null;
    choices.push(withLowAudio(choice, lowSize, destination, limitBytes));
  }
  choices.sort((a, b) => a.quality - b.quality);
  if (includeSmall) return choices;
  const large = choices.filter((c) => c.quality >= 360);
  return large.length > 0 ? large : choices;
}

/**
 * The MP3's bitrate: a Telegram chat gets the smaller file (its bot sends 50 MB), LINE PC and this
 * computer the fuller one.
 */
export const MP3_BITRATE_KBPS: Readonly<Record<YtdlDestination, number>> = { telegram: 128, lineSelf: 192, local: 192 };

/** The MP3 button's and the progress line's name for it: a format, the same in every language. */
export const MP3_LABEL = 'MP3';

/** The menu's MP3: the video's sound alone, at the bitrate its destination gets. */
export interface YtdlAudioChoice {
  kind: 'audio';
  label: string;
  bitrateKbps: number;
  /** Length × bitrate; `null` when the site gave no length. */
  sizeBytes: number | null;
}

/** The MP3 of a video `durationS` seconds long, going to `destination`. */
export function mp3Choice(durationS: number, destination: YtdlDestination): YtdlAudioChoice {
  const bitrateKbps = MP3_BITRATE_KBPS[destination];
  const sizeBytes = Number.isFinite(durationS) && durationS > 0 ? Math.round((durationS * bitrateKbps * 1000) / 8) : null;
  return { kind: 'audio', label: MP3_LABEL, bitrateKbps, sizeBytes };
}

/** Whether the estimate already says the file is over `limitBytes` (null: no limit). Unknown sizes are tried. */
export function exceedsLimit(choice: Pick<YtdlChoice, 'sizeBytes'>, limitBytes: SizeLimit): boolean {
  return limitBytes !== null && choice.sizeBytes !== null && choice.sizeBytes > limitBytes;
}

export const MAX_FLOW_BUTTONS = 12;
export const MAX_FLOW_BUTTON_LABEL = 64;

/**
 * A bot step's `buttons` field: one button per line, `label | input`. A line without `|` uses
 * the same text for both. A blank line between buttons starts a new group (`rowStart`); at most
 * `MAX_FLOW_BUTTONS`.
 */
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

/**
 * A step's `buttonImages`: one line per button that has a picture, `input | picture`, matched to
 * its button by the input — a flow may put buttons of its own around the step's (the forward's
 * "analyze" line comes first), so the place in the list says nothing.
 */
export function formatButtonImages(buttons: readonly FlowButton[]): string {
  return buttons.filter((b) => b.image).map((b) => `${b.input} | ${b.image}`).join('\n');
}

/** `input | value` lines (`buttonImages`, `buttonLinks`) by the input they belong to. */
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

/** The buttons with their pictures (`formatButtonImages`); a button with none stays as it is. */
export function withButtonImages(buttons: readonly FlowButton[], images: string | undefined): FlowButton[] {
  const byInput = valuesByInput(images);
  return buttons.map((button) => {
    const image = byInput.get(button.input);
    return image ? { ...button, image } : button;
  });
}

/**
 * A step's `buttonLinks`: one line per button that opens an address, `input | https URL`, matched
 * to its button by the input like `formatButtonImages`. The button keeps its input: a chat that has
 * no link buttons runs it.
 */
export function formatButtonLinks(buttons: readonly FlowButton[]): string {
  return buttons.filter((b) => b.url).map((b) => `${b.input} | ${b.url}`).join('\n');
}

/** The buttons with the addresses they open (`formatButtonLinks`); only an https address counts. */
export function withButtonLinks(buttons: readonly FlowButton[], links: string | undefined): FlowButton[] {
  const byInput = valuesByInput(links);
  return buttons.map((button) => {
    const url = byInput.get(button.input);
    return url && /^https:\/\/[^\s]+$/i.test(url) ? { ...button, url } : button;
  });
}

export interface YtdlMenuLabels {
  /** The "analyze" (summary) button's label, first in a link's whole menu; left out where there is none. */
  analyze?: string;
  /** The subtitles (.srt) button's label; left out for a video with no subtitles. */
  subtitles?: string;
  /**
   * A video with subtitles in several languages to choose from (Netflix): one button each, in
   * place of the single subtitles button — its label, and the language tag its input carries.
   */
  subtitleLanguages?: ReadonlyArray<{ label: string; language: string }>;
  /**
   * An episode's own buttons for its series (Netflix: "episodes", "previous", "next"), ready-made:
   * last, in a group of their own; the languages and qualities give way to them.
   */
  seriesButtons?: readonly FlowButton[];
  /**
   * The button that opens the title to watch (Netflix), ready-made with the address a chat's link
   * button opens (`FlowButton.url`): first of the last group, before the series' buttons.
   */
  openButton?: FlowButton;
  /** `{{size}}` = "95 MB". */
  size: string;
  /** Over what the chat can be sent: saved on the computer only. `{{size}}` = "900 MB". */
  sizeSavedOnly: string;
  unknownSize: string;
}

export function formatMegabytes(bytes: number): string {
  const mb = bytes / 1_000_000;
  return `${mb >= 10 ? Math.round(mb) : Math.max(0.1, Math.round(mb * 10) / 10)} MB`;
}

/** `95 MB`, or with the "saved to computer" words when it is over what the chat can be sent. */
function sizeText(choice: Pick<YtdlChoice, 'sizeBytes'>, sendLimitBytes: SizeLimit, labels: YtdlMenuLabels): string {
  const size = choice.sizeBytes === null ? labels.unknownSize : formatMegabytes(choice.sizeBytes);
  const template = exceedsLimit(choice, sendLimitBytes) ? labels.sizeSavedOnly : labels.size;
  return fillTemplate(template, { size });
}

/** `720p · 95 MB`: a desktop menu's button. */
function sizedLabel(
  choice: Pick<YtdlChoice, 'label' | 'sizeBytes'>,
  sendLimitBytes: SizeLimit,
  labels: YtdlMenuLabels,
): string {
  return `${choice.label} · ${sizeText(choice, sendLimitBytes, labels)}`;
}

/**
 * A bot chat's menu names the sizes in its text, so its buttons can be short: `720p 95 MB, …,
 * MP3 21 MB` — the qualities, then the MP3 when there is one.
 */
export function ytdlSizeList(
  choices: readonly YtdlChoice[],
  audio: YtdlAudioChoice | null,
  sendLimitBytes: SizeLimit,
  labels: YtdlMenuLabels,
): string {
  const items: ReadonlyArray<Pick<YtdlChoice, 'label' | 'sizeBytes'>> = audio ? [...choices, audio] : choices;
  return items.map((c) => `${c.label} ${sizeText(c, sendLimitBytes, labels)}`).join(', ');
}

/**
 * The download menu under a video: one button per quality, then the MP3 (when `audio` is given),
 * then the subtitles (when the video has them). A choice over `sendLimitBytes` (what the chat can
 * be sent now; null on the computer) still gets a button and says it is only saved to the
 * computer. The subtitles need no download tools, so they stay while downloads are off; the button
 * limit cuts qualities, never the MP3 or the subtitles.
 *
 * With `labels.analyze` (a link's whole menu) "analyze" comes first, the summary needing no download tools either.
 *
 * `compact` is a bot chat's menu (its text lists the sizes, `ytdlSizeList`): "analyze" in a group
 * of its own, the MP3 and the subtitles in one, then the bare qualities in a group of their own,
 * so a phone shows short rows instead of a column of pairs.
 *
 * A title that opens to watch ends with "open" (`labels.openButton`) and, an episode of a series,
 * the series' buttons (`labels.seriesButtons`), a group of their own.
 */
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

/** The subtitles button, or one per language when the video offers a choice (`subtitleLanguages`), `room` at most. */
function subtitleButtons(url: string, labels: YtdlMenuLabels, room: number): FlowButton[] {
  if (labels.subtitleLanguages && labels.subtitleLanguages.length > 0) {
    return labels.subtitleLanguages.slice(0, Math.max(0, room)).map(({ label, language }) => ({ label, input: `${url} srt:${language}` }));
  }
  return labels.subtitles === undefined ? [] : [{ label: labels.subtitles, input: `${url} srt` }];
}

/** The groups in order; `compact`, each after the first non-empty one begins its own rows (`rowStart`). */
export function startsGroups(compact: boolean, ...groups: FlowButton[][]): FlowButton[] {
  const out: FlowButton[] = [];
  for (const group of groups) {
    group.forEach((button, i) => out.push(compact && i === 0 && out.length > 0 ? { ...button, rowStart: true } : button));
  }
  return out;
}

/**
 * A link's menu when the read got no qualities (YouTube's bot check): "analyze" (the summary) and
 * "download", which reads the video again for the download menu (`DOWNLOAD_MENU`). A label left
 * out leaves its button out.
 */
export function buildVideoEntryButtons(url: string, labels: { analyze?: string; download?: string }): FlowButton[] {
  return [
    ...(labels.analyze === undefined ? [] : [{ label: labels.analyze, input: `${url} summary` }]),
    ...(labels.download === undefined ? [] : [{ label: labels.download, input: `${url} ${DOWNLOAD_MENU}` }]),
  ];
}

/**
 * A pasted video's preview: up to 10 minutes at 480p, up to 20 minutes at
 * 360p, longer ones none; 480p is the most a preview ever is, 360p the least.
 */
export const PREVIEW_MAX_SECONDS = 20 * 60;
const PREVIEW_480_SECONDS = 10 * 60;
const PREVIEW_MIN_QUALITY = 360;

/**
 * The quality a preview downloads, or null for none. The quality its length allows, else the
 * best below it down to 360p — always one whose estimate is known and fits `limitBytes` (what
 * this person gets in this chat). Measured: YouTube 480p is 4–11 MB a minute (6
 * typical), 360p 3–7; bilibili 480P 6–6.5, 360P 4–5 — so the size, not the length, decides
 * whether one fits a 49 MB Telegram bot.
 */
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
  /** Never 100 before the download has finished; null when no total is known. */
  percent: number | null;
  /** Smoothed over the last few seconds; null until there are two samples far enough apart. */
  bytesPerSecond: number | null;
  /** Null without a total or a speed. */
  etaSeconds: number | null;
}

/** Samples closer than this are too noisy to time; the next one measures across both. */
const SPEED_WINDOW_MS = 500;
/** Weight of the newest measurement: a dip or a burst moves the speed, a single one does not. */
const SPEED_SMOOTHING = 0.3;

/**
 * yt-dlp reports each stream on its own (video, then audio), each counting from zero. This adds
 * the finished ones up so the line reads as one download, measured against the menu's estimate
 * when there is one, and times it for a speed and the time left.
 */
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

/** `12:34`, or `1:02:03` past an hour. */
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

/** Linux allows 255 bytes per name; leave room for " (12)" and the extension. */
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

/**
 * A file name for a video title that is valid on Windows, macOS and Linux alike: no reserved
 * characters or names, no trailing dots or spaces, NFC, and at most 200 UTF-8 bytes before the
 * extension. Falls back to `video` when nothing usable is left. A `tag` (the quality, `720p`)
 * follows the title in parentheses and survives a long title: the title is cut, not the tag.
 */
export function safeVideoFileName(title: string, ext: string, tag = ''): string {
  const cleanTag = tag.replace(/[^a-z0-9]/gi, '');
  const suffix = cleanTag ? ` (${cleanTag})` : '';
  const name = safeNameStem(title, FILE_NAME_MAX_BYTES - suffix.length, 'video');
  const cleanExt = ext.replace(/^\./, '').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp4';
  return `${name}${suffix}.${cleanExt}`;
}

/** A folder name under the same rules as `safeVideoFileName`, with no extension; `fallback` when nothing usable is left. */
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

/** `name.mp4` → `name (2).mp4`. */
export function numberedFileName(fileName: string, n: number): string {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return `${fileName} (${n})`;
  return `${fileName.slice(0, dot)} (${n})${fileName.slice(dot)}`;
}

export type YtdlToolStatus = 'missing' | 'installing' | 'ready' | 'broken' | 'custom';

export type YtdlFailureCategory =
  | 'youtubeChanged'
  /** yt-dlp offers fewer formats than the watch page listed: one quality, not every download. */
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
  /** Whose download it was; absent means YouTube. */
  site?: LinkSiteId;
}

export interface YtdlToolsState {
  status: YtdlToolStatus;
  /** This platform has a pinned build at all (false on, e.g., Windows ARM64 without x64 tools). */
  supported: boolean;
  progress?: YtdlInstallProgress;
  ytdlpVersion?: string;
  ffmpegVersion?: string;
  /** Total download size for this platform, in bytes, before anything is installed. */
  downloadBytes: number;
  /** Where the tools live, for the dialog and the settings card. */
  location: string;
  nightly: boolean;
  customPaths?: { ytdlp: string; ffmpegDir: string };
  /**
   * The last download failed the way a YouTube change makes yt-dlp fail, and no newer yt-dlp has
   * been installed since. Downloads are off until one is.
   */
  youtubeChangedAt?: string;
  /** The same for every other site: one site's change pauses that site's downloads only. */
  siteChangedAt?: SiteChangedMap;
  lastFailure?: YtdlLastFailure;
  /** The last install or update attempt failed, in English (localised by the renderer). */
  installError?: string;
  lastCheckedAt?: string;
}

/**
 * `site`'s downloads can run: the tools are there and no change of that site waits for a newer
 * yt-dlp. `pausable` false: a site Yobi downloads itself first, which such a change does not stop.
 */
export function ytdlDownloadReady(
  state: Pick<YtdlToolsState, 'status' | 'youtubeChangedAt' | 'siteChangedAt'>,
  site: LinkSiteId,
  pausable = true,
): boolean {
  return (state.status === 'ready' || state.status === 'custom') && !(pausable && siteChangedAt(state, site));
}
