import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { isNineGagHost, parseNineGagUrl } from '../../../shared/linkSites/nineGagLinks';
import { FlowUserError } from '../userError';
import { bestReplies, busiestThreads, nineGagComments, nineGagPost, nineGagPostOf, type NineGagCommentPage } from './nineGagPosts';
import type { PostLink, SiteReadOptions } from './postReader';
import { stayOnHosts } from './siteFetch';
import type { XPost, XThread } from './xPosts';
import type { XRead } from './xReader';

/*
 * Reads a 9GAG post as a visitor, through the two JSON endpoints its own pages call: the post, and
 * its comments on a cached host of their own. Neither wants a cookie, a sign-in or a window.
 */

const POST_API = 'https://9gag.com/v1/post';
const COMMENT_HOST = 'comment-cdn.9gag.com';
const COMMENT_API = `https://${COMMENT_HOST}/v2/cacheable/comment-list.json`;
/** The comment service's name for 9GAG's site, a constant every 9GAG page carries (`commentOptions.appId`). */
const COMMENT_APP_ID = 'a_dd8f2b7d304a10edaf6f29517ea0ca4100a43d1b';

/** Top-level comments asked for, in one request. */
const COMMENT_COUNT = 100;
/** Replies are one more request per thread: only the busiest threads near the top get it. */
const THREADS_READ = 3;
const THREADS_AMONG = 20;
const REPLIES_ASKED = 50;
const REPLIES_KEPT = 5;

const stayOnNineGag = stayOnHosts('9GAG', isNineGagHost);
const stayOnCommentHost = stayOnHosts('9GAG', (host) => host.toLowerCase() === COMMENT_HOST);

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function getJson(url: string, guard: (host: string) => void, signal: AbortSignal | undefined): Promise<{ status: number; text: string }> {
  return fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), Accept: 'application/json' },
    validateRedirectHost: guard,
    signal,
  });
}

/**
 * A comment request's address. The comment service knows a post by its http address: the https one
 * answers 200 with no comments at all.
 */
function commentsUrl(postId: string, params: Record<string, string>): string {
  const query = new URLSearchParams({
    appId: COMMENT_APP_ID,
    ...params,
    url: `http://9gag.com/gag/${postId}`,
    origin: 'https://9gag.com',
  });
  return `${COMMENT_API}?${query.toString()}`;
}

async function commentPage(postId: string, params: Record<string, string>, signal: AbortSignal | undefined, parent?: XPost): Promise<NineGagCommentPage> {
  const { status, text } = await getJson(commentsUrl(postId, params), stayOnCommentHost, signal);
  const page = status === 200 ? nineGagComments(parseJson(text), postId, parent) : null;
  if (!page) throw new Error(`the comment service answered HTTP ${status}${status === 200 ? ' without a comment list' : ''}`);
  return page;
}

/** A thread's best replies; none when they cannot be read. A Stop ends the read. */
async function threadReplies(postId: string, parent: XPost, signal: AbortSignal | undefined): Promise<XPost[]> {
  try {
    const page = await commentPage(postId, { commentId: parent.id, level: '2', count: String(REPLIES_ASKED) }, signal, parent);
    return bestReplies(page.comments, REPLIES_KEPT);
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`😂 [9GAG] Replies unreadable: ${err instanceof Error ? err.message : String(err)}`);
    return [];
  }
}

/** The post's comments, the busiest threads with their best replies under them. */
async function readComments(post: XPost, signal: AbortSignal | undefined): Promise<XPost[]> {
  const { comments, total } = await commentPage(post.id, { count: String(COMMENT_COUNT), type: 'hot' }, signal);
  // Empty for a post that has some is how a wrong post address looks, not an error.
  if (total === 0) sendLog(`😂 [9GAG] Post ${post.id} says ${post.replyCount} comment(s), the comment service knows none`);
  const replies = new Map<string, XPost[]>();
  for (const thread of busiestThreads(comments, THREADS_AMONG, THREADS_READ)) {
    replies.set(thread.id, await threadReplies(post.id, thread, signal));
  }
  return comments.flatMap((comment) => [comment, ...(replies.get(comment.id) ?? [])]);
}

/**
 * The post and, when `comments`, its most popular comments; `value` null when there is none (404
 * for one that does not exist or was removed). `signal` (a flow's Stop) aborts the request in flight.
 */
export async function readNineGagThread({ url }: Pick<PostLink, 'url'>, { comments, signal }: Pick<SiteReadOptions, 'comments' | 'signal'>): Promise<XRead<XThread>> {
  const link = parseNineGagUrl(url);
  if (!link) return { status: 400, value: null };
  const { status, text } = await getJson(`${POST_API}?id=${link.id}`, stayOnNineGag, signal);
  if (status !== 200) {
    sendLog(`😂 [9GAG] Post ${link.id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  const post = nineGagPostOf(parseJson(text), link.id);
  if (!post) {
    throw new FlowUserError('flow.error.xPageUnreadable', { url: link.url }, '9GAG answered something other than the post (the site may have changed its API)');
  }
  const focal = nineGagPost(post);
  const replies = comments && focal.replyCount > 0
    ? await readComments(focal, signal).catch((err: unknown) => {
      // A Stop is not an unreadable comment list: it ends the read.
      signal?.throwIfAborted();
      sendLog(`😂 [9GAG] Comments unreadable: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    })
    : [];
  sendLog(`😂 [9GAG] Read — ${focal.media.length} media, ${replies.length} comment(s)`);
  return { status: 200, value: { focal, replies } };
}
