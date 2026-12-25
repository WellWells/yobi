import { ReadCache } from '../downloader/readCache';
import { YOUTUBE_SEARCH_PERIODS } from '../../shared/linkSites/youtubeSearchLinks';
import type { YoutubeSearchPeriod, YoutubeSearchSort } from '../../shared/linkSites/youtubeSearchLinks';
import { strictYoutubeVideoId } from '../../shared/youtubeUrl';
import type { YoutubeFetch } from './innertube';
import { YoutubeShapeError, YoutubeStatusError, askInnertube } from './innertube';
import { readChannelList } from './youtubeFeed';
import type { YoutubeChannelOrder, YoutubeFeedVideo } from './youtubeFeed';
import {
  readChannelResults, readCommentPage, readReplies, readResolvedChannel, readSearchPage, readVideoDetails, youtubeChannelUrl,
} from './youtubeParse';
import type { YoutubeChannel, YoutubeComment, YoutubeCommentThread, YoutubeVideo, YoutubeVideoDetails } from './youtubeParse';

const PERIODS = {
  today: { filter: 2, maxAgeSeconds: 86_400 * 1.5 },
  week: { filter: 3, maxAgeSeconds: 86_400 * 8 },
  month: { filter: 4, maxAgeSeconds: 86_400 * 32 },
  year: { filter: 5, maxAgeSeconds: 86_400 * 367 },
} as const satisfies Record<YoutubeSearchPeriod, { filter: number; maxAgeSeconds: number }>;

const BY_VIEWS = 3;
const ONLY_VIDEOS = [16, 1] as const;
const ONLY_CHANNELS = 'EgIQAg==';

export function searchParams(order: 0 | typeof BY_VIEWS, period?: YoutubeSearchPeriod): string {
  const filter = [...(period ? [8, PERIODS[period].filter] : []), ...ONLY_VIDEOS];
  return Buffer.from([...(order ? [8, order] : []), 18, filter.length, ...filter]).toString('base64');
}

const ENOUGH_RESULTS = 15;
const SEARCH_TTL_MS = 10 * 60_000;
const REPLY_THREADS_MAX = 5;

export interface YoutubeSearchRequest {
  query: string;
  sort: YoutubeSearchSort;
  period?: YoutubeSearchPeriod;
  offset: number;
  limit: number;
}

export interface YoutubeSearchAnswer {
  videos: YoutubeVideo[];
  more: boolean;
}

export interface YoutubeCommentsRequest {
  newest: boolean;
  limit: number;
  withReplies: boolean;
}

export interface YoutubeCommentsAnswer {
  video: YoutubeVideoDetails;
  off: boolean;
  total: string;
  comments: (YoutubeComment & { replies?: YoutubeComment[] })[];
}

export interface YoutubeChannelAnswer {
  channel: { name: string; url: string };
  videos: YoutubeFeedVideo[];
  others: YoutubeChannel[];
  rough?: true;
}

export interface YoutubeService {
  search(request: YoutubeSearchRequest, signal?: AbortSignal): Promise<YoutubeSearchAnswer>;
  channel(channel: string, order: YoutubeChannelOrder, signal?: AbortSignal): Promise<YoutubeChannelAnswer>;
  video(link: string, signal?: AbortSignal): Promise<YoutubeVideoDetails>;
  comments(link: string, request: YoutubeCommentsRequest, signal?: AbortSignal): Promise<YoutubeCommentsAnswer>;
}

interface SearchPool {
  videos: YoutubeVideo[];
  nextToken: string;
}

function byAge(a: YoutubeVideo, b: YoutubeVideo): number {
  return (a.ageSeconds ?? Number.MAX_SAFE_INTEGER) - (b.ageSeconds ?? Number.MAX_SAFE_INTEGER);
}

function byViews(a: YoutubeVideo, b: YoutubeVideo): number {
  return (b.views ?? -1) - (a.views ?? -1);
}

function within(period: YoutubeSearchPeriod | undefined, videos: readonly YoutubeVideo[]): YoutubeVideo[] {
  return period ? videos.filter((video) => video.ageSeconds === null || video.ageSeconds <= PERIODS[period].maxAgeSeconds) : [...videos];
}

function requireVideoId(link: string): string {
  const id = strictYoutubeVideoId(link) ?? (/^[\w-]{11}$/.test(link.trim()) ? link.trim() : null);
  if (!id) throw new Error(`Not a YouTube video: "${link}". Pass the video's link or its 11-character id.`);
  return id;
}

export function channelAddress(input: string): string | null {
  const value = input.trim();
  if (/^UC[\w-]{22}$/.test(value)) return youtubeChannelUrl(value);
  if (/^@\S+$/.test(value)) return `https://www.youtube.com/${encodeURI(value)}`;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(?:www|m)\./, '');
  if (host !== 'youtube.com' || url.username || url.password || url.port) return null;
  const path = /^\/(?:@[^/]+|(?:channel|c|user)\/[^/]+)/.exec(url.pathname)?.[0];
  return path ? `https://www.youtube.com${path}` : null;
}

export interface YoutubeServiceDeps {
  fetch: YoutubeFetch;
  hl: () => string;
}

export function createYoutubeService({ fetch, hl }: YoutubeServiceDeps): YoutubeService {
  const pools = new ReadCache<SearchPool>();

  async function searchPage(body: Readonly<Record<string, string>>, signal?: AbortSignal): Promise<SearchPool> {
    const page = readSearchPage(await askInnertube(fetch, 'search', body, hl(), signal), hl());
    if (!page.hasList && !body.continuation) throw new YoutubeShapeError('search results');
    return { videos: page.videos, nextToken: page.nextToken };
  }

  async function firstPool({ query, sort, period }: YoutubeSearchRequest, signal?: AbortSignal): Promise<SearchPool> {
    if (sort === 'relevance') {
      const found = await searchPage({ query, params: searchParams(0, period) }, signal);
      return { ...found, videos: within(period, found.videos) };
    }
    const narrower = (['week', 'month', 'year'] as const).filter((option) => !period || YOUTUBE_SEARCH_PERIODS.indexOf(option) < YOUTUBE_SEARCH_PERIODS.indexOf(period));
    const tries = sort === 'views'
      ? [{ order: BY_VIEWS, period } as const]
      : narrower.map((option) => ({ order: 0, period: option } as const));
    let videos: YoutubeVideo[] = [];
    for (const attempt of [...tries, { order: 0, period } as const]) {
      videos = within(attempt.period, (await searchPage({ query, params: searchParams(attempt.order, attempt.period) }, signal)).videos);
      if (videos.length >= ENOUGH_RESULTS) break;
    }
    return { videos: videos.sort(sort === 'views' ? byViews : byAge), nextToken: '' };
  }

  async function details(link: string, signal?: AbortSignal): Promise<YoutubeVideoDetails> {
    const id = requireVideoId(link);
    const video = readVideoDetails(await askInnertube(fetch, 'next', { videoId: id }, hl(), signal), id);
    if (!video) throw new Error('YouTube shows no such video: it may be private, removed or never existed.');
    return video;
  }

  async function findChannel(input: string, signal?: AbortSignal): Promise<{ id: string; others: YoutubeChannel[] }> {
    const address = channelAddress(input);
    if (address) {
      try {
        const id = readResolvedChannel(await askInnertube(fetch, 'navigation/resolve_url', { url: address }, hl(), signal));
        if (id) return { id, others: [] };
      } catch (err) {
        if (!(err instanceof YoutubeStatusError) || err.status !== 404) throw err;
      }
      if (!input.trim().startsWith('@')) throw new Error(`YouTube has no channel at ${address}`);
    }
    const found = readChannelResults(await askInnertube(fetch, 'search', { query: input.trim(), params: ONLY_CHANNELS }, hl(), signal));
    if (found.length === 0) throw new Error(`YouTube found no channel named "${input.trim()}"`);
    return { id: found[0].id, others: found.slice(1, 5) };
  }

  return {
    async search(request, signal) {
      const query = request.query.trim();
      const key = [hl(), request.sort, request.period ?? '', query].join('\n');
      const kept = pools.get(key);
      const pool: SearchPool = kept ? { ...kept, videos: [...kept.videos] } : await firstPool({ ...request, query }, signal);
      const end = request.offset + request.limit;
      while (pool.videos.length <= end && pool.nextToken) {
        const next = await searchPage({ continuation: pool.nextToken }, signal);
        const known = new Set(pool.videos.map((video) => video.id));
        const added = within(request.period, next.videos).filter((video) => !known.has(video.id));
        pool.videos.push(...added);
        pool.nextToken = added.length > 0 ? next.nextToken : '';
      }
      if (pool.videos.length > 0) pools.set(key, pool, SEARCH_TTL_MS);
      return { videos: pool.videos.slice(request.offset, end), more: pool.videos.length > end };
    },

    async channel(input, order, signal) {
      const { id, others } = await findChannel(input, signal);
      const feed = await readChannelList(fetch, id, order, hl(), signal);
      return { channel: { name: feed.name, url: youtubeChannelUrl(id) }, videos: feed.videos, others, ...(feed.rough ? { rough: true as const } : {}) };
    },

    video: details,

    async comments(link, { newest, limit, withReplies }, signal) {
      const video = await details(link, signal);
      if (!video.commentsToken) return { video, off: true, total: '', comments: [] };
      const ask = async (continuation: string) => readCommentPage(await askInnertube(fetch, 'next', { continuation }, hl(), signal));
      const first = await ask(video.commentsToken);
      let page = newest && first.newestToken ? await ask(first.newestToken) : first;
      const threads: YoutubeCommentThread[] = [...page.threads];
      while (threads.length < limit && page.nextToken && page.threads.length > 0) {
        page = await ask(page.nextToken);
        threads.push(...page.threads);
      }
      const shown = threads.slice(0, limit);
      const answered = withReplies ? shown.filter((thread) => thread.repliesToken).slice(0, REPLY_THREADS_MAX) : [];
      const replies = new Map(await Promise.all(answered.map(async (thread) => (
        [thread.id, readReplies(await askInnertube(fetch, 'next', { continuation: thread.repliesToken }, hl(), signal))] as const
      ))));
      return {
        video,
        off: false,
        total: first.total,
        comments: shown.map(({ repliesToken: _token, ...comment }) => {
          const under = replies.get(comment.id);
          return under && under.length > 0 ? { ...comment, replies: under } : comment;
        }),
      };
    },
  };
}
