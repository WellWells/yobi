export interface YahooRealtimePost {
  id: string;
  author: string;
  name: string;
  text: string;
  createdAt: number;
  link: string;
  replies: number;
  reposts: number;
  quotes: number;
  likes: number;
  images: string[];
  replyTo?: string;
}

export interface YahooRealtimeTimeline {
  total: number;
  posts: YahooRealtimePost[];
  paging: { path: string; params: Record<string, string> } | null;
  focal: YahooRealtimePost | null;
}

export interface YahooRealtimeTrend {
  word: string;
  genre: string;
  related: string[];
  posts: number;
  rankUp: number;
  link: string;
}

export interface YahooRealtimeTopic {
  title: string;
  summary: string;
  posts: number;
  createdAt: number;
  link: string;
  buzzing: boolean;
}

export const YAHOO_REALTIME_ORIGIN = 'https://search.yahoo.co.jp';

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function readPageData(html: string): Json | null {
  const match = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  if (!match) return null;
  try {
    const data = JSON.parse(match[1]) as { props?: { pageProps?: { pageData?: unknown } } };
    const pageData = data.props?.pageProps?.pageData;
    return isObject(pageData) ? pageData : null;
  } catch {
    return null;
  }
}

function plainText(value: unknown): string {
  return str(value).replace(/\tSTART\t|\tEND\t/g, '').replace(/[ \t]+\n/g, '\n').trim();
}

function absolute(url: string): string {
  if (!url) return '';
  try {
    return new URL(url, YAHOO_REALTIME_ORIGIN).toString();
  } catch {
    return '';
  }
}

function imagesOf(media: unknown): string[] {
  return list(media).flatMap((entry) => {
    if (!isObject(entry) || entry.type !== 'image' || !isObject(entry.item)) return [];
    const url = str(entry.item.mediaUrl);
    return url.startsWith('https://') ? [url] : [];
  });
}

export function parsePost(entry: unknown): YahooRealtimePost | null {
  if (!isObject(entry)) return null;
  const id = str(entry.id);
  const author = str(entry.screenName);
  if (!/^\d+$/.test(id) || !author) return null;
  const replyTo = str(entry.inReplyTo);
  return {
    id,
    author,
    name: str(entry.name),
    text: plainText(entry.displayText),
    createdAt: num(entry.createdAt) * 1_000,
    link: `https://x.com/${author}/status/${id}`,
    replies: num(entry.replyCount),
    reposts: num(entry.rtCount),
    quotes: num(entry.qtCount),
    likes: num(entry.likesCount),
    images: imagesOf(entry.media),
    ...(replyTo ? { replyTo } : {}),
  };
}

function postsOf(timeline: unknown): YahooRealtimePost[] {
  if (!isObject(timeline)) return [];
  return list(timeline.entry).map(parsePost).filter((post): post is YahooRealtimePost => post !== null);
}

function totalOf(timeline: unknown): number {
  return isObject(timeline) && isObject(timeline.head) ? num(timeline.head.totalResultsAvailable) : 0;
}

function pagingOf(pagination: unknown): YahooRealtimeTimeline['paging'] {
  if (!isObject(pagination) || !str(pagination.path).startsWith('/')) return null;
  const params: Record<string, string> = {};
  if (isObject(pagination.params)) {
    for (const [key, value] of Object.entries(pagination.params)) {
      const text = str(value);
      if (text) params[key] = text;
    }
  }
  return { path: str(pagination.path), params };
}

export function parseTimelinePage(pageData: Json): YahooRealtimeTimeline {
  return {
    total: totalOf(pageData.timeline),
    posts: postsOf(pageData.timeline),
    paging: pagingOf(pageData.pagination),
    focal: parsePost(pageData.bestTweet),
  };
}

export function parseTimelineJson(body: unknown): { total: number; posts: YahooRealtimePost[] } {
  const timeline = isObject(body) ? body.timeline : undefined;
  return { total: totalOf(timeline), posts: postsOf(timeline) };
}

export function searchErrorOf(pageData: Json): string {
  return isObject(pageData.searchError) ? str(pageData.searchError.errorType) : '';
}

function parseTrend(item: unknown): YahooRealtimeTrend | null {
  if (!isObject(item)) return null;
  const word = str(item.query).trim();
  if (!word) return null;
  return {
    word,
    genre: str(item.genre),
    related: list(item.childBuzz).map(str).filter(Boolean),
    posts: num(item.tweetCount),
    rankUp: num(item.rankUp),
    link: absolute(str(item.url)) || `${YAHOO_REALTIME_ORIGIN}/realtime/search?p=${encodeURIComponent(word)}`,
  };
}

export function parseTrends(pageData: Json): YahooRealtimeTrend[] {
  const buzz = isObject(pageData.buzzTrend) ? pageData.buzzTrend : {};
  return [...list(buzz.items), ...list(buzz.otherItems)].map(parseTrend).filter((trend): trend is YahooRealtimeTrend => trend !== null);
}

function parseTopic(item: unknown): YahooRealtimeTopic | null {
  if (!isObject(item)) return null;
  const title = str(item.title).trim();
  const link = absolute(str(item.url));
  if (!title || !link) return null;
  return {
    title,
    summary: str(item.summary).trim(),
    posts: num(item.tweetCount),
    createdAt: num(item.createdAt) * 1_000,
    link,
    buzzing: item.isBuzzNow === true,
  };
}

export function parseTopics(pageData: Json): YahooRealtimeTopic[] {
  const matome = isObject(pageData.matomeList) ? pageData.matomeList : {};
  return list(matome.items).map(parseTopic).filter((topic): topic is YahooRealtimeTopic => topic !== null);
}
