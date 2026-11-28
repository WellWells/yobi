/**
 * Yahoo! JAPAN Realtime Search, read as a visitor: a search (newest or most popular), the trending
 * words with Yahoo's topic summaries, and one post's replies. The first page of each comes from
 * the server-rendered page; more come from the API the page itself calls
 * (`/realtime/api/v1<path>`, 10 posts a call), paged the way the page pages it: newest-first
 * searches by `oldestTweetId`, popular searches and a post's replies by `start` (an offset
 * timeline given `oldestTweetId` answers its first page again).
 */
import {
  parseTimelineJson, parseTimelinePage, parseTopics, parseTrends, readPageData, searchErrorOf, YAHOO_REALTIME_ORIGIN,
  type YahooRealtimePost, type YahooRealtimeTimeline, type YahooRealtimeTopic, type YahooRealtimeTrend,
} from './yahooRealtimeParse';

export type YahooRealtimeSort = 'latest' | 'popular';

/** One GET: the status and body. `json` asks for the API's JSON instead of a page. */
export type YahooRealtimeFetch = (url: string, kind: 'page' | 'json', signal?: AbortSignal) => Promise<{ status: number; text: string }>;

export interface YahooRealtimeSearch {
  total: number;
  posts: YahooRealtimePost[];
}

export interface YahooRealtimeReplies {
  post: YahooRealtimePost;
  /** Replies Yahoo holds in all. */
  total: number;
  replies: YahooRealtimePost[];
}

export interface YahooRealtimeService {
  search: (query: string, sort: YahooRealtimeSort, limit: number, signal?: AbortSignal) => Promise<YahooRealtimeSearch>;
  trends: (signal?: AbortSignal) => Promise<{ trends: YahooRealtimeTrend[]; topics: YahooRealtimeTopic[] }>;
  /** null when the post does not exist, was deleted or is protected (Yahoo's `zeromatch`, no `bestTweet`). */
  replies: (postId: string, limit: number, signal?: AbortSignal) => Promise<YahooRealtimeReplies | null>;
}

const REALTIME = `${YAHOO_REALTIME_ORIGIN}/realtime`;
/** The API's page size: a call never adds more than this. */
const API_PAGE = 10;
/** Calls after the first page, whatever the limit: 100 posts at most for a search. */
const MAX_API_CALLS = 8;

export class YahooRealtimeError extends Error {
  override name = 'YahooRealtimeError';
}

async function pageData(fetch: YahooRealtimeFetch, url: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const { status, text } = await fetch(url, 'page', signal);
  if (status === 404) throw new YahooRealtimeError(`Yahoo Realtime Search has no page at ${url} (HTTP 404)`);
  if (status !== 200) throw new YahooRealtimeError(`Yahoo Realtime Search is not answering right now (HTTP ${status})`);
  const data = readPageData(text);
  if (!data) throw new YahooRealtimeError('Yahoo Realtime Search answered a page without its data (it may have changed)');
  return data;
}

/**
 * Adds API pages to a first page until `limit` posts, an empty page, or a page with nothing new.
 * `offset` pages by count (`start`), otherwise by the oldest id read so far.
 */
async function pageOn(
  fetch: YahooRealtimeFetch,
  first: YahooRealtimeTimeline,
  limit: number,
  offset: boolean,
  keep: (post: YahooRealtimePost) => boolean,
  signal?: AbortSignal,
): Promise<YahooRealtimePost[]> {
  const seen = new Set<string>();
  const posts: YahooRealtimePost[] = [];
  const add = (batch: readonly YahooRealtimePost[]): number => {
    let added = 0;
    for (const post of batch) {
      if (seen.has(post.id) || !keep(post)) continue;
      seen.add(post.id);
      posts.push(post);
      added += 1;
    }
    return added;
  };
  add(first.posts);
  let read = first.posts.length;
  const paging = first.paging;
  for (let call = 1; paging && posts.length < limit && read < first.total && call <= MAX_API_CALLS; call++) {
    const oldest = posts.at(-1)?.id;
    const params = new URLSearchParams({
      ...paging.params,
      b: String(call),
      ...(offset ? { start: String(read) } : oldest ? { oldestTweetId: oldest } : {}),
    });
    const { status, text } = await fetch(`${REALTIME}/api/v1${paging.path}?${params}`, 'json', signal);
    if (status !== 200) break;
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      break;
    }
    const batch = parseTimelineJson(body).posts;
    read += batch.length;
    if (batch.length === 0 || add(batch) === 0) break;
    if (batch.length < API_PAGE) break;
  }
  return posts.slice(0, limit);
}

export function createYahooRealtimeService(fetch: YahooRealtimeFetch): YahooRealtimeService {
  return {
    async search(query, sort, limit, signal) {
      const url = `${REALTIME}/search?p=${encodeURIComponent(query)}&ei=UTF-8${sort === 'popular' ? '&md=h' : ''}`;
      const data = await pageData(fetch, url, signal);
      const refused = searchErrorOf(data);
      if (refused) throw new YahooRealtimeError(`Yahoo Realtime Search refused the query (${refused})`);
      const first = parseTimelinePage(data);
      const posts = await pageOn(fetch, first, limit, sort === 'popular', () => true, signal);
      return { total: Math.max(first.total, posts.length), posts };
    },

    async trends(signal) {
      const [top, topics] = await Promise.all([
        pageData(fetch, `${REALTIME}/`, signal),
        pageData(fetch, `${REALTIME}/search/matome`, signal),
      ]);
      return { trends: parseTrends(top), topics: parseTopics(topics) };
    },

    async replies(postId, limit, signal) {
      const data = await pageData(fetch, `${REALTIME}/search/tweet/${postId}?detail=1`, signal).catch((err: unknown) => {
        if (err instanceof YahooRealtimeError && err.message.includes('HTTP 404')) return null;
        throw err;
      });
      if (!data) return null;
      const first = parseTimelinePage(data);
      if (first.focal?.id !== postId) return null;
      const replies = await pageOn(fetch, first, limit, true, (post) => post.replyTo === postId, signal);
      return { post: first.focal, total: Math.max(first.total, replies.length), replies };
    },
  };
}
