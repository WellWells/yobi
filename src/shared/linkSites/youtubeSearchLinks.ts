import { negatedBefore, normalizeIntentText } from '../intentText';

export const YOUTUBE_SEARCH_SORTS = ['relevance', 'views', 'newest'] as const;
export type YoutubeSearchSort = (typeof YOUTUBE_SEARCH_SORTS)[number];

export const YOUTUBE_SEARCH_PERIODS = ['today', 'week', 'month', 'year'] as const;
export type YoutubeSearchPeriod = (typeof YOUTUBE_SEARCH_PERIODS)[number];

export const YOUTUBE_SEARCH_PAGES_MAX = 5;
export const YOUTUBE_QUERY_MAX_CHARS = 100;

export interface YoutubeSearchView {
  sort: YoutubeSearchSort;
  page: number;
  period?: YoutubeSearchPeriod;
  notListed: boolean;
}

export interface YoutubeSearchLink extends YoutubeSearchView {
  query: string;
  url: string;
}

const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);
const VIEW_PARAM = 'yobi';
const NOT_LISTED = 'none';
const FIRST_VIEW: YoutubeSearchView = { sort: 'relevance', page: 1, notListed: false };

function inLink(query: string): string {
  return query.replace(/[^\p{L}\p{M}\p{N}._~-]/gu, encodeURIComponent);
}

export function youtubeSearchUrl(query: string, view: Partial<YoutubeSearchView> = {}): string {
  const { sort, page, period, notListed } = { ...FIRST_VIEW, ...view };
  const base = `https://www.youtube.com/results?search_query=${inLink(query)}`;
  if (notListed) return `${base}&${VIEW_PARAM}=${NOT_LISTED}`;
  if (period) return `${base}&${VIEW_PARAM}=${sort}:${page}:${period}`;
  if (page > 1) return `${base}&${VIEW_PARAM}=${sort}:${page}`;
  return sort === 'relevance' ? base : `${base}&${VIEW_PARAM}=${sort}`;
}

function viewOf(raw: string | null): YoutubeSearchView {
  if (raw === NOT_LISTED) return { ...FIRST_VIEW, notListed: true };
  const [name = '', number = '1', within = ''] = (raw ?? '').split(':');
  const sort = YOUTUBE_SEARCH_SORTS.find((option) => option === name);
  const page = /^\d$/.test(number) ? Number(number) : 0;
  const period = YOUTUBE_SEARCH_PERIODS.find((option) => option === within);
  if (!sort || page < 1 || page > YOUTUBE_SEARCH_PAGES_MAX) return FIRST_VIEW;
  return { sort, page, ...(period ? { period } : {}), notListed: false };
}

function searchOf(raw: string, view: YoutubeSearchView): YoutubeSearchLink | null {
  const query = raw.replace(/\p{Cs}/gu, '').replace(/\s+/g, ' ').trim();
  return query && query.length <= YOUTUBE_QUERY_MAX_CHARS ? { query, ...view, url: youtubeSearchUrl(query, view) } : null;
}

export function youtubeListUrl(query: string, view: Partial<Pick<YoutubeSearchView, 'sort' | 'period'>>): string | null {
  return searchOf(query, { ...FIRST_VIEW, ...view })?.url ?? null;
}

export function parseYoutubeSearchUrl(token: string): YoutubeSearchLink | null {
  if (!/^https?:\/\//i.test(token)) return null;
  let url: URL;
  try {
    url = new URL(token);
  } catch {
    return null;
  }
  if (!HOSTS.has(url.hostname.toLowerCase()) || url.username || url.password || url.port) return null;
  if (url.pathname.replace(/\/+$/, '') !== '/results') return null;
  return searchOf(url.searchParams.get('search_query') ?? '', viewOf(url.searchParams.get(VIEW_PARAM)));
}

const SEARCH_PHRASE = /^youtube[\s:：]+(?:(?:搜尋|搜索)[\s:：]+)?(\S.*)$/is;
const QUESTION_END = /(?:\?|[嗎吗呢][.!。~]*)$/;

export function youtubeSearchPhrase(text: string): string | null {
  const words = SEARCH_PHRASE.exec(text.trim())?.[1] ?? '';
  if (!words || /:\/\//.test(words) || QUESTION_END.test(normalizeIntentText(words).trim())) return null;
  return searchOf(words, FIRST_VIEW)?.url ?? null;
}

const FINDS = /找(?![不出到回人])|(?:推薦|推荐)(?!系統|系统|機制|机制|演算法|算法|給|给)|(?<![a-z])(?:find|recommend|suggest|show\s+me|look(?:ing)?\s+for)(?![a-z])/gi;
const VIDEOS = /影片|視頻|视频|(?<![a-z])videos?(?![a-z])/i;
const KNOWN_VIDEO = /[這这那此][支部個个則则]|我(?:的|們的|们的)|(?<![a-z])(?:this|that|my|our)(?![a-z])/i;
const FOR_MAKING = /下載|下载|剪輯|剪辑|軟體|软件|工具|標題|标题|(?<![a-z])(?:download|edit|tool|software|app|title)(?:s|ing|or|ers?)?(?![a-z])/i;
const ASKS_HOW =/怎麼|怎么|怎樣|怎样|如何|為什麼|为什么|(?<![a-z])(?:how|why)(?![a-z])/i;

export function asksForYoutubeVideos(text: string): boolean {
  return text.split(/[。！？!?；;\n]/).some((sentence) => {
    if (!/youtube/i.test(sentence) || !VIDEOS.test(sentence) || /:\/\//.test(sentence)) return false;
    if (KNOWN_VIDEO.test(sentence) || FOR_MAKING.test(sentence)) return false;
    return [...sentence.matchAll(FINDS)].some(({ index }) => !ASKS_HOW.test(sentence.slice(0, index)) && !negatedBefore(sentence, index));
  });
}
