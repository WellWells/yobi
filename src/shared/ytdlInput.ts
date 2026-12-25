import { matchVideoRef, videoOpens, videoHasEpisodes, videoHasSubtitles, videoHasSummary, videoIsAudioOnly, videoIsWordsOnly, withoutShareTitle } from './linkSites/rows';
import type { LinkMatch, VideoRef, VideoSiteId } from './linkSites/types';

export type YtdlQuality = string;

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
