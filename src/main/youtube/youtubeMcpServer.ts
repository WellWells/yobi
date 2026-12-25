import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { YOUTUBE_SEARCH_PERIODS, YOUTUBE_SEARCH_SORTS, youtubeListUrl } from '../../shared/linkSites/youtubeSearchLinks';
import { ToolResultWithVideoList, createToolServer, type ToolServer } from '../mcp/inProcessServer';
import { ALSO_NAMED, ENUM_ALIASES } from '../mcp/schemaAliases';
import { YOUTUBE_CHANNEL_ORDERS } from './youtubeFeed';
import type { YoutubeComment, YoutubeVideo } from './youtubeParse';
import type { YoutubeService } from './youtubeService';

export const YOUTUBE_SERVER_NAME = 'YouTube Search';

export const RESULT_MAX_CHARS = 12_000;
const SEARCH_LIMIT_MAX = 30;
const SEARCH_OFFSET_MAX = 100;
const COMMENTS_MAX = 100;
const COMMENT_MAX_CHARS = 500;
const DESCRIPTION_MAX_CHARS = 5_000;
const FEED_DESCRIPTION_MAX_CHARS = 200;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;
const VIDEO_INPUT = 'The video\'s link or its 11-character id';

export const YOUTUBE_TOOLS: Tool[] = [
  {
    name: 'youtube_search',
    description:
      'Find videos on YouTube by words. Returns title, channel, length, views, how long ago it went up, and the link the other tools take. "sort" views or newest orders the matching videos; "period" keeps recent uploads.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words to search for, as typed into YouTube; add the channel\'s name to look for its videos', [ALSO_NAMED]: ['q', 'keyword', 'keywords', 'text'] },
        sort: {
          type: 'string',
          enum: [...YOUTUBE_SEARCH_SORTS],
          description: 'Default relevance',
          [ENUM_ALIASES]: {
            popular: 'views', popularity: 'views', viewcount: 'views', view_count: 'views', 'most viewed': 'views',
            latest: 'newest', recent: 'newest', date: 'newest', upload_date: 'newest',
          },
          [ALSO_NAMED]: ['order', 'sort_by'],
        },
        period: { type: 'string', enum: [...YOUTUBE_SEARCH_PERIODS], description: 'Uploaded within this time; default any time', [ALSO_NAMED]: ['upload_date', 'published_within'] },
        limit: { type: 'number', description: `Max videos (default 10, at most ${SEARCH_LIMIT_MAX})`, [ALSO_NAMED]: ['max_results', 'count'] },
        offset: { type: 'number', description: 'next_offset of the previous result, for more' },
        show_list: { type: 'boolean', description: 'true when the user wants videos to watch or choose from: they get this search as a list with buttons under your answer. Leave out when only you need the result', [ALSO_NAMED]: ['show', 'list', 'display'] },
      },
      required: ['query'],
    },
    annotations: { title: 'Find videos', ...READ_ONLY },
  },
  {
    name: 'youtube_channel',
    description:
      'A YouTube channel\'s videos, 15 at most: its latest, its most watched, or its Shorts, each with the exact upload time, views and the start of its description.',
    inputSchema: {
      type: 'object',
      properties: {
        channel: { type: 'string', description: 'The channel\'s link, @handle or name', [ALSO_NAMED]: ['url', 'handle', 'name', 'channel_id'] },
        show: {
          type: 'string',
          enum: [...YOUTUBE_CHANNEL_ORDERS],
          description: 'Default latest (without Shorts)',
          [ENUM_ALIASES]: { newest: 'latest', recent: 'latest', views: 'popular', 'most viewed': 'popular' },
          [ALSO_NAMED]: ['sort', 'order'],
        },
      },
      required: ['channel'],
    },
    annotations: { title: 'List a channel\'s videos', ...READ_ONLY },
  },
  {
    name: 'youtube_video',
    description:
      'One YouTube video\'s details: title, channel, upload date, views, likes and its full description (chapters, links, credits). Not what is said in it.',
    inputSchema: {
      type: 'object',
      properties: { video: { type: 'string', description: VIDEO_INPUT, [ALSO_NAMED]: ['url', 'link', 'video_id', 'id'] } },
      required: ['video'],
    },
    annotations: { title: 'Read a video\'s details', ...READ_ONLY },
  },
  {
    name: 'youtube_comments',
    description:
      'Read the comments under a YouTube video: author, text, likes, number of replies. For what viewers think of it. The result says how many were read and how many are shown.',
    inputSchema: {
      type: 'object',
      properties: {
        video: { type: 'string', description: VIDEO_INPUT, [ALSO_NAMED]: ['url', 'link', 'video_id', 'id'] },
        sort: {
          type: 'string',
          enum: ['top', 'newest'],
          description: 'Default top',
          [ENUM_ALIASES]: { relevance: 'top', popular: 'top', best: 'top', latest: 'newest', recent: 'newest', time: 'newest' },
          [ALSO_NAMED]: ['order'],
        },
        count: { type: 'number', description: `Comments to read (default 40, at most ${COMMENTS_MAX})`, [ALSO_NAMED]: ['limit', 'max', 'max_results'] },
        replies: { type: 'boolean', description: 'Also read the replies under the first few comments that have them', [ALSO_NAMED]: ['include_replies'] },
      },
      required: ['video'],
    },
    annotations: { title: 'Read comments', ...READ_ONLY },
  },
];

type Args = Record<string, unknown>;

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing required argument: ${field}`);
  return value.trim();
}

function limitOf(value: unknown, fallback: number, max: number, min = 1): number {
  const parsed = typeof value === 'string' && value.trim() ? Number(value) : value;
  const number = typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : fallback;
  return Math.min(Math.max(Math.floor(number), min), max);
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function fitted<T>(items: readonly T[]): T[] {
  let room = RESULT_MAX_CHARS - 1_000;
  const cut = items.findIndex((item) => {
    room -= JSON.stringify(item).length + 1;
    return room < 0;
  });
  return cut < 0 ? [...items] : items.slice(0, Math.max(1, cut));
}

function videoView(video: YoutubeVideo): Record<string, unknown> {
  return {
    title: video.title,
    channel: video.channel,
    ...(video.live ? { live_now: true } : {}),
    ...(video.length ? { length: video.length } : {}),
    ...(video.views === null ? {} : { [video.live ? 'watching' : 'views']: video.views }),
    ...(video.published ? { published: video.published } : {}),
    link: video.url,
  };
}

async function search(service: YoutubeService, args: Args, signal: AbortSignal): Promise<unknown> {
  const period = YOUTUBE_SEARCH_PERIODS.find((option) => option === args.period);
  const offset = limitOf(args.offset, 0, SEARCH_OFFSET_MAX, 0);
  const query = requireString(args.query, 'query');
  const view = { sort: YOUTUBE_SEARCH_SORTS.find((option) => option === args.sort) ?? 'relevance', ...(period ? { period } : {}) };
  const { videos, more } = await service.search({ query, ...view, offset, limit: limitOf(args.limit, 10, SEARCH_LIMIT_MAX) }, signal);
  const shown = fitted(videos.map(videoView));
  const next = offset + shown.length;
  const list = args.show_list === true && videos.length > 0 ? youtubeListUrl(query, view) : null;
  const result = {
    videos: shown,
    ...((more || shown.length < videos.length) && next <= SEARCH_OFFSET_MAX ? { next_offset: next } : {}),
    ...(videos.length === 0 && offset === 0 ? { note: `YouTube found no video for these words${period ? ' in this period. Try a longer one' : '. Try other words'}.` } : {}),
  };
  return list ? new ToolResultWithVideoList(result, list) : result;
}

const ROUGH_LIST = 'YouTube gave only approximate times and views just now; youtube_video has a video\'s exact date.';

async function channel(service: YoutubeService, args: Args, signal: AbortSignal): Promise<unknown> {
  const show = YOUTUBE_CHANNEL_ORDERS.find((option) => option === args.show) ?? 'latest';
  const found = await service.channel(requireString(args.channel, 'channel'), show, signal);
  return {
    ...(found.channel.name ? { channel: found.channel.name } : {}),
    link: found.channel.url,
    show,
    videos: fitted(found.videos.map((video) => ({
      title: video.title,
      ...(video.published ? { published: video.published } : {}),
      ...(video.views === null ? {} : { views: video.views }),
      ...(video.viewsLabel ? { views: video.viewsLabel } : {}),
      ...(video.description ? { description: clip(video.description, FEED_DESCRIPTION_MAX_CHARS) } : {}),
      link: video.url,
    }))),
    ...(found.videos.length === 0 ? { note: 'The channel has no videos of this kind.' } : found.rough ? { note: ROUGH_LIST } : {}),
    ...(found.others.length > 0 ? { other_matches: found.others.map(({ name, handle, subscribers, url }) => ({ name, handle, subscribers, link: url })) } : {}),
  };
}

async function video(service: YoutubeService, args: Args, signal: AbortSignal): Promise<unknown> {
  const found = await service.video(requireString(args.video, 'video'), signal);
  return {
    title: found.title,
    channels: found.channels,
    published: found.published,
    ...(found.views === null ? {} : { views: found.views }),
    ...(found.likes ? { likes: found.likes } : {}),
    comments: found.commentsToken ? 'on' : 'off',
    description: clip(found.description, DESCRIPTION_MAX_CHARS),
    link: found.url,
  };
}

function commentView(comment: YoutubeComment): Record<string, unknown> {
  return {
    author: comment.author,
    ...(comment.byChannel ? { by_channel: true } : {}),
    text: clip(comment.text, COMMENT_MAX_CHARS),
    published: comment.published,
    ...(comment.likes ? { likes: comment.likes } : {}),
    ...(comment.replyCount ? { reply_count: comment.replyCount } : {}),
  };
}

async function comments(service: YoutubeService, args: Args, signal: AbortSignal): Promise<unknown> {
  const newest = args.sort === 'newest';
  const found = await service.comments(requireString(args.video, 'video'), {
    newest,
    limit: limitOf(args.count, 40, COMMENTS_MAX),
    withReplies: args.replies === true || args.replies === 'true',
  }, signal);
  const shown = fitted(found.comments.map((comment) => ({
    ...commentView(comment),
    ...(comment.replies ? { replies: comment.replies.map(commentView) } : {}),
  })));
  return {
    video: found.video.title,
    link: found.video.url,
    ...(found.total ? { total: found.total } : {}),
    sort: newest ? 'newest' : 'top',
    read: found.comments.length,
    shown: shown.length,
    comments: shown,
    ...(found.off ? { note: 'Comments are turned off for this video.' } : {}),
  };
}

const HANDLERS: Readonly<Record<string, typeof search>> = {
  youtube_search: search, youtube_channel: channel, youtube_video: video, youtube_comments: comments,
};

export function createYoutubeMcpServer(service: YoutubeService): ToolServer {
  return createToolServer({
    name: YOUTUBE_SERVER_NAME,
    tools: YOUTUBE_TOOLS,
    dispatch: async (name, args, signal) => {
      const handler = HANDLERS[name];
      if (!handler) throw new Error(`Unknown tool: ${name}`);
      return handler(service, args, signal);
    },
  });
}
