import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { parseFacebookUrl } from '../../shared/facebookLinks';
import { localIso } from '../x/xMcpServer';
import { createToolServer, type ToolServer } from '../mcp/inProcessServer';
import { ALSO_NAMED } from '../mcp/schemaAliases';
import type { XMedia, XPost, XThread } from '../flow/skills/xPosts';
import { facebookFeedUrl, facebookSearchUrl, newestFirst, type FacebookFeedPost } from '../flow/skills/facebookFeed';
import type { FacebookFriends, FacebookProfile } from '../flow/skills/facebookProfile';

export const FACEBOOK_SERVER_NAME = 'Facebook';

export interface FacebookServiceLike {
  read: (url: string, maxComments: number, replies?: boolean, signal?: AbortSignal) => Promise<XThread>;
  list: (url: string, max: number, signal?: AbortSignal) => Promise<{ posts: FacebookFeedPost[]; profile: FacebookProfile | null }>;
  friends: (max: number, signal?: AbortSignal) => Promise<FacebookFriends>;
}

const POST_COMMENTS_MAX = 40;
export const COMMENTS_TOOL_MAX = 300;
export const LIST_MAX = 30;
export const FRIENDS_TOOL_MAX = 500;
const LIST_TEXT_MAX = 600;
const COMMENT_TEXT_MAX = 1_000;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

const POST_URL_HINT = 'https://www.facebook.com/reel/<id>/, /<page>/posts/<id>, /groups/<group>/posts/<id>, /photo.php?fbid=<id>, /watch/?v=<id>, or a share link';

export const FACEBOOK_TOOLS: Tool[] = [
  {
    name: 'facebook_post',
    description:
      'Read one Facebook post, photo, reel or video: author, time, text (a shared post\'s text quoted under it), the photo and video URLs, its counts — reactions (total and by kind), comments and shares — and up to 40 comments. For more comments use facebook_comments. Share links (facebook.com/share/…, fb.watch) work too. Posts only friends or a group\'s members may see need the user signed in to Facebook in Yobi.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: `The post, photo, reel or video URL (${POST_URL_HINT})` },
        max_comments: { type: 'number', description: `Max comments (default 20, at most ${POST_COMMENTS_MAX})` },
      },
      required: ['url'],
    },
    annotations: { title: 'Read a Facebook post', ...READ_ONLY },
  },
  {
    name: 'facebook_comments',
    description:
      `Read many comments of one Facebook post — up to ${COMMENTS_TOOL_MAX}, in Facebook's "all comments" order, not only the most relevant — to analyze what people say: each comment's author, time, text and reactions, with its replies under it (reply_list) while max allows — comments first, then their replies. max counts comments and replies together. Use it when asked about all or most of the comments; for a quick look facebook_post's 40 are enough. Reading 300 takes about a minute.`,
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: `The post URL (${POST_URL_HINT})` },
        max: { type: 'number', description: `Max comments and replies together (default 100, at most ${COMMENTS_TOOL_MAX})` },
      },
      required: ['url'],
    },
    annotations: { title: 'Read a Facebook post\'s comments', ...READ_ONLY },
  },
  {
    name: 'facebook_search',
    description:
      `Search Facebook posts (public posts, Pages and groups the user can see), as Facebook's own search lists them: each post's author, where it was posted, time, opening text, link, and its reactions, comments and shares. recent=true lists the newest first instead of Facebook's "top" order. Up to ${LIST_MAX} posts; about 3 more load every 2–3 seconds. Needs the user signed in to Facebook in Yobi.`,
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to search for, as typed into Facebook\'s search box' },
        recent: { type: 'boolean', description: 'Newest posts first (default false: Facebook\'s top results)', [ALSO_NAMED]: ['newest', 'latest'] },
        max: { type: 'number', description: `Max posts (default 10, at most ${LIST_MAX})` },
      },
      required: ['query'],
    },
    annotations: { title: 'Search Facebook posts', ...READ_ONLY },
  },
  {
    name: 'facebook_feed',
    description:
      `Read a Facebook Page, a person's profile or a group: its name, followers, friends or members, category and websites, and its latest posts, newest first as the page lists them (a pinned post may come first) — each post's author, time, opening text, link, and its reactions, comments and shares. Up to ${LIST_MAX} posts. A private group needs the signed-in account to be a member. Needs the user signed in to Facebook in Yobi.`,
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'The Page, profile or group URL (https://www.facebook.com/<page>/, /profile.php?id=<id>, /groups/<group>/), or a Page\'s name' },
        max: { type: 'number', description: `Max posts (default 10, at most ${LIST_MAX})` },
      },
      required: ['url'],
    },
    annotations: { title: 'Read a Facebook Page, profile or group', ...READ_ONLY },
  },
  {
    name: 'facebook_friends',
    description:
      `The signed-in user's own Facebook friends: how many (Facebook's count), and their names and profile links, in the order Facebook lists them. max sets how many names to list (default 20; 0 for the count alone; at most ${FRIENDS_TOOL_MAX} — reading 500 takes about a minute). Only the user's own friends, not another person's. Needs the user signed in to Facebook in Yobi.`,
    inputSchema: {
      type: 'object',
      properties: {
        max: { type: 'number', description: `Max friends to list (default 20, 0 for the count alone, at most ${FRIENDS_TOOL_MAX})` },
      },
    },
    annotations: { title: 'Count and list your Facebook friends', ...READ_ONLY },
  },
];

function mediaView(media: XMedia): Record<string, unknown> {
  const video = media.variants[0];
  return { kind: media.kind, url: video?.url ?? media.image, ...(video ? { poster: media.image } : {}) };
}

function who(post: XPost): string {
  return post.author ? `@${post.author}` : post.name;
}

function clip(text: string, max: number): { text: string; text_cut?: true } {
  return text.length > max ? { text: `${text.slice(0, max)}…`, text_cut: true } : { text };
}

function postView(post: XPost): Record<string, unknown> {
  return { author: who(post), name: post.name, time: localIso(post.createdAt), text: post.text, link: post.link };
}

function commentView(comment: XPost): Record<string, unknown> {
  return {
    author: comment.name || who(comment),
    time: localIso(comment.createdAt),
    ...clip(comment.text, COMMENT_TEXT_MAX),
    likes: comment.likeCount,
    ...(comment.replyCount > 0 ? { replies: comment.replyCount } : {}),
  };
}

function withReplyList(comment: XPost, read: readonly XPost[]): Record<string, unknown> {
  const replies = read.filter((r) => r.inReplyTo === comment.id);
  return { ...commentView(comment), ...(replies.length ? { reply_list: replies.map(commentView) } : {}) };
}

function listPostView(post: FacebookFeedPost): Record<string, unknown> {
  return {
    author: post.author,
    ...(post.postedIn ? { posted_in: post.postedIn } : {}),
    time: post.createdAt ? localIso(post.createdAt) : '',
    ...clip(post.text, LIST_TEXT_MAX),
    ...(post.sharedText ? { shared_text: clip(post.sharedText, LIST_TEXT_MAX).text } : {}),
    ...(post.mediaCount ? { media: post.mediaCount } : {}),
    link: post.link,
    reactions: post.reactions,
    ...(Object.keys(post.reactionKinds).length ? { reactions_by_kind: post.reactionKinds } : {}),
    comments: post.comments,
    shares: post.shares,
  };
}

const NEWEST_WORDS = new Set(['recent', 'newest', 'latest', 'new', 'chronological', 'date', 'time', '最新']);

function wantsNewest(args: Record<string, unknown>): boolean {
  if (args.recent === true || args.recent === 'true') return true;
  const order = args.order ?? args.sort ?? args.sort_by;
  return typeof order === 'string' && NEWEST_WORDS.has(order.trim().toLowerCase());
}

function limitOf(value: unknown, fallback: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.min(Math.floor(value), max) : fallback;
}

function postRef(args: Record<string, unknown>): string {
  const raw = typeof args.url === 'string' ? args.url.trim() : '';
  const ref = parseFacebookUrl(raw);
  if (!ref || ref.story) {
    throw new Error(`Not a Facebook post URL: '${raw}'. Expected ${POST_URL_HINT}. For a Page, profile or group use facebook_feed.`);
  }
  return ref.url;
}

function profileView(profile: FacebookProfile): Record<string, unknown> {
  const fields: Record<string, unknown> = { kind: profile.kind, name: profile.name };
  if (profile.verified) fields.verified = true;
  for (const key of ['category', 'followers', 'following', 'friends', 'members'] as const) {
    if (profile[key]) fields[key] = profile[key];
  }
  if (profile.websites.length) fields.websites = profile.websites;
  return fields;
}

const EMPTY_FRIENDS_NOTE = 'No friends were found. Either the account has none, or Facebook changed its page and Yobi could not read it — say so rather than claiming there are none.';

const EMPTY_LIST_NOTE = 'No posts were found. Either there are none the signed-in account can see, or Facebook changed its page and Yobi could not read it — say so rather than claiming there are none.';

const PARTIAL_NOTE = 'The read reached its time limit: the post may have more comments or replies than these. Tell the user it covers only what was read.';

function partialView(thread: XThread, read: number, wanted: number): Record<string, unknown> {
  return thread.cut && read < wanted ? { partial: true, note: PARTIAL_NOTE } : {};
}

async function dispatch(service: FacebookServiceLike, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  switch (name) {
    case 'facebook_post': {
      const thread = await service.read(postRef(args), POST_COMMENTS_MAX, false, signal);
      const { focal } = thread;
      const media = focal.media.length > 0 ? focal.media : focal.quoteMedia;
      const wanted = limitOf(args.max_comments, 20, POST_COMMENTS_MAX);
      const comments = thread.replies.slice(0, wanted);
      return {
        post: postView(focal),
        media: media.map(mediaView),
        reactions: focal.likeCount,
        ...(focal.reactionKinds && Object.keys(focal.reactionKinds).length ? { reactions_by_kind: focal.reactionKinds } : {}),
        comment_count: focal.replyCount,
        ...(focal.shareCount !== undefined ? { shares: focal.shareCount } : {}),
        comments_read: comments.length,
        ...partialView(thread, comments.length, wanted),
        comments: comments.map(commentView),
      };
    }
    case 'facebook_comments': {
      const max = limitOf(args.max, 100, COMMENTS_TOOL_MAX);
      const thread = await service.read(postRef(args), max, true, signal);
      const read = thread.replies.slice(0, max);
      const comments = read.filter((c) => !c.inReplyTo);
      const replies = read.length - comments.length;
      return {
        post: { author: thread.focal.name || who(thread.focal), link: thread.focal.link, ...clip(thread.focal.text, LIST_TEXT_MAX) },
        comment_count: thread.focal.replyCount,
        comments_read: comments.length,
        replies_read: replies,
        ...partialView(thread, read.length, max),
        comments: comments.map((c) => withReplyList(c, read)),
      };
    }
    case 'facebook_search': {
      const query = typeof args.query === 'string' ? args.query.trim() : '';
      if (!query) throw new Error('Pass query: what to search for.');
      const recent = wantsNewest(args);
      const read = (await service.list(facebookSearchUrl(query, recent), limitOf(args.max, 10, LIST_MAX), signal)).posts;
      const posts = recent ? newestFirst(read) : read;
      return { query, order: recent ? 'newest' : 'top', posts_read: posts.length, posts: posts.map(listPostView), ...(posts.length ? {} : { note: EMPTY_LIST_NOTE }) };
    }
    case 'facebook_feed': {
      const raw = typeof args.url === 'string' ? args.url.trim() : '';
      const url = facebookFeedUrl(raw);
      if (!url) {
        throw new Error(`Not a Facebook Page, profile or group: '${raw}'. Expected https://www.facebook.com/<page>/, /profile.php?id=<id> or /groups/<group>/. For one post use facebook_post.`);
      }
      const { posts, profile } = await service.list(url, limitOf(args.max, 10, LIST_MAX), signal);
      return {
        page: url,
        ...(profile ? { profile: profileView(profile) } : {}),
        posts_read: posts.length,
        posts: posts.map(listPostView),
        ...(posts.length ? {} : { note: EMPTY_LIST_NOTE }),
      };
    }
    case 'facebook_friends': {
      const max = typeof args.max === 'number' && Number.isFinite(args.max) && args.max <= 0 ? 0 : limitOf(args.max, 20, FRIENDS_TOOL_MAX);
      const { count, listed, friends } = await service.friends(max, signal);
      if (count === 0 && friends.length === 0) return { friend_count: 0, note: EMPTY_FRIENDS_NOTE };
      return {
        friend_count: count,
        ...(listed && listed !== count ? { friends_in_list: listed } : {}),
        friends_read: friends.length,
        ...(friends.length ? { friends: friends.map((f) => ({ name: f.name, link: f.link })) } : {}),
      };
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

export function createFacebookMcpServer(service: FacebookServiceLike): ToolServer {
  return createToolServer({
    name: FACEBOOK_SERVER_NAME,
    tools: FACEBOOK_TOOLS,
    dispatch: (name, args, signal) => dispatch(service, name, args, signal),
  });
}
