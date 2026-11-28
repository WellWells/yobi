/**
 * In-process MCP server for Yahoo! JAPAN Realtime Search: what Japanese posters on X are saying
 * (search, newest or most popular), what is trending in Japan with Yahoo's topic summaries, and one
 * post's replies. Read as a visitor, no X sign-in. Takes the service as a parameter; the real one
 * is wired in yahooRealtimeConnection.ts.
 */
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { localIsoString } from '../../shared/localTime';
import { parseXPostUrl } from '../../shared/xHandles';
import { createToolServer, type ToolServer } from '../mcp/inProcessServer';
import type { YahooRealtimePost } from './yahooRealtimeParse';
import type { YahooRealtimeService, YahooRealtimeSort } from './yahooRealtimeService';

export const YAHOO_REALTIME_SERVER_NAME = 'Yahoo Realtime';

const POSTS_MAX = 40;
const TRENDS_MAX = 30;
const TOPICS_MAX = 30;
/**
 * The whole result, as the JSON the agent reads: whole on a BYOK observation (16,000) and on a
 * browser run's newest one (24,000), like `ptt_read_post`. Posts past it are left off the end and
 * the result says how many were shown.
 */
export const RESULT_MAX_CHARS = 12_000;
/** A post's text past this is cut: one long post must not push the others out. */
const TEXT_MAX_CHARS = 600;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

export const YAHOO_REALTIME_TOOLS: Tool[] = [
  {
    name: 'yahoo_realtime_search',
    description:
      `Search what people in Japan post on X, through Yahoo! JAPAN Realtime Search (no X sign-in needed). Yahoo indexes Japanese-language posts only, about the last 30 days: write the query in Japanese for the best results (台湾, not 台灣). sort "latest" (default) = newest first; "popular" = the most reacted-to of about the last day. Returns the total Yahoo holds and up to ${POSTS_MAX} posts with author, time, text, link and reply/repost/like counts.`,
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search words, Japanese preferred; space = AND' },
        sort: { type: 'string', enum: ['latest', 'popular'], description: 'latest (default) or popular' },
        limit: { type: 'number', description: `Max posts (default 20, at most ${POSTS_MAX})` },
      },
      required: ['query'],
    },
    annotations: { title: 'Search Japanese posts on X', ...READ_ONLY },
  },
  {
    name: 'yahoo_realtime_trends',
    description:
      "What Japan is posting about right now, from Yahoo! JAPAN Realtime Search: the trending words in Yahoo's rank order (each with its category, words posted with it, post count and search link) and Yahoo's own written summaries of the topics people are discussing (title, summary, post count, time). To read the posts behind a trend, follow up with yahoo_realtime_search on its word.",
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: `Max trending words (default 20, at most ${TRENDS_MAX})` },
        topics: { type: 'number', description: `Max topic summaries (default 10, at most ${TOPICS_MAX}; 0 = none)` },
      },
    },
    annotations: { title: 'Read trends in Japan', ...READ_ONLY },
  },
  {
    name: 'yahoo_realtime_replies',
    description:
      `Read one X post and its Japanese-language replies, from Yahoo! JAPAN Realtime Search (no X sign-in needed; usually far more than X shows a visitor). Works for a post in any language; the replies are only the Japanese ones Yahoo holds. Returns the post, the reply total Yahoo holds and up to ${POSTS_MAX} replies in Yahoo's order.`,
    inputSchema: {
      type: 'object',
      properties: {
        post: { type: 'string', description: 'The post URL (https://x.com/<account>/status/<id>) or its numeric id' },
        limit: { type: 'number', description: `Max replies (default 20, at most ${POSTS_MAX})` },
      },
      required: ['post'],
    },
    annotations: { title: 'Read replies to an X post', ...READ_ONLY },
  },
];

function localTime(ms: number): string {
  return ms ? localIsoString(new Date(ms)) : '';
}

function clip(text: string): string {
  return text.length > TEXT_MAX_CHARS ? `${text.slice(0, TEXT_MAX_CHARS)}…` : text;
}

function postView(post: YahooRealtimePost): Record<string, unknown> {
  return {
    author: `@${post.author}`,
    name: post.name,
    time: localTime(post.createdAt),
    text: clip(post.text),
    link: post.link,
    replies: post.replies,
    reposts: post.reposts,
    likes: post.likes,
    ...(post.images[0] ? { image: post.images[0] } : {}),
  };
}

/** Drops items off the end of `items` until the whole result fits RESULT_MAX_CHARS. */
function fitted<T>(items: readonly T[], build: (shown: readonly T[]) => Record<string, unknown>): Record<string, unknown> {
  let count = items.length;
  let result = build(items);
  while (count > 1 && JSON.stringify(result).length > RESULT_MAX_CHARS) {
    count = Math.max(1, Math.floor(count * 0.8));
    result = build(items.slice(0, count));
  }
  return result;
}

function limitOf(value: unknown, fallback: number, max: number, min = 1): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.floor(value), min), max);
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing required argument: ${field}`);
  return value.trim();
}

/** A post id from an x.com / twitter.com post URL, a Yahoo post page URL, or the bare id. */
export function postIdOf(raw: string): string | null {
  if (/^\d{5,25}$/.test(raw)) return raw;
  const yahoo = /search\.yahoo\.co\.jp\/realtime\/search\/tweet\/(\d{5,25})/.exec(raw);
  if (yahoo) return yahoo[1];
  return parseXPostUrl(raw)?.id ?? null;
}

async function dispatch(service: YahooRealtimeService, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  switch (name) {
    case 'yahoo_realtime_search': {
      const query = requireString(args.query, 'query');
      const sort: YahooRealtimeSort = args.sort === 'popular' ? 'popular' : 'latest';
      const { total, posts } = await service.search(query, sort, limitOf(args.limit, 20, POSTS_MAX), signal);
      return fitted(posts, (shown) => ({
        query,
        sort,
        total,
        shown: shown.length,
        posts: shown.map(postView),
        ...(total === 0 ? { note: 'No Japanese post matched. Yahoo holds Japanese posts only: try the Japanese word.' } : {}),
      }));
    }
    case 'yahoo_realtime_trends': {
      const { trends, topics } = await service.trends(signal);
      const shownTrends = trends.slice(0, limitOf(args.limit, 20, TRENDS_MAX));
      const shownTopics = topics.slice(0, limitOf(args.topics, 10, TOPICS_MAX, 0));
      return fitted(shownTopics, (topicsShown) => ({
        trends: shownTrends.map((trend, index) => ({
          rank: index + 1,
          word: trend.word,
          ...(trend.genre ? { genre: trend.genre } : {}),
          ...(trend.related.length > 0 ? { related: trend.related.slice(0, 6) } : {}),
          posts: trend.posts,
          link: trend.link,
        })),
        topics: topicsShown.map((topic) => ({
          title: topic.title,
          summary: clip(topic.summary),
          posts: topic.posts,
          time: localTime(topic.createdAt),
          ...(topic.buzzing ? { buzzing: true } : {}),
          link: topic.link,
        })),
      }));
    }
    case 'yahoo_realtime_replies': {
      const raw = requireString(args.post, 'post');
      const id = postIdOf(raw);
      if (!id) throw new Error(`Not an X post: '${raw}'. Pass https://x.com/<account>/status/<id> or the numeric id.`);
      const read = await service.replies(id, limitOf(args.limit, 20, POSTS_MAX), signal);
      if (!read) {
        throw new Error(`Yahoo Realtime Search does not hold post ${id}: it does not exist, was deleted or is protected.`);
      }
      return fitted(read.replies, (shown) => ({
        post: postView(read.post),
        reply_total: read.total,
        replies_shown: shown.length,
        replies: shown.map(postView),
      }));
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

export function createYahooRealtimeMcpServer(service: YahooRealtimeService): ToolServer {
  return createToolServer({
    name: YAHOO_REALTIME_SERVER_NAME,
    tools: YAHOO_REALTIME_TOOLS,
    dispatch: (name, args, signal) => dispatch(service, name, args, signal),
  });
}
