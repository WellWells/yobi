import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { parseBlueskyUrl, type BlueskyLink } from '../../../shared/linkSites/blueskyLinks';
import { FlowUserError } from '../userError';
import { blueskyAnswer, blueskyPost, blueskyReplies, type BlueskyRead } from './blueskyPosts';
import { blueskyVideoVariants } from './blueskyVideo';
import { obj } from './jsonPick';
import type { PostLink, SiteReadOptions } from './postReader';
import { stayOnHosts } from './siteFetch';
import type { XThread } from './xPosts';
import type { XRead } from './xReader';

/*
 * Reads a Bluesky post signed out, through the public API the site's own pages call: the post alone
 * for a forward, with up to two hundred replies (all it gives, no further pages) for the analysis,
 * in one request either way.
 */

const API_HOST = 'public.api.bsky.app';
const stayOnApi = stayOnHosts('Bluesky', (host) => host === API_HOST);
/** Direct replies and theirs. */
const REPLY_DEPTH = 2;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function getThread(link: BlueskyLink, depth: number, signal: AbortSignal | undefined): Promise<{ status: number; body: unknown }> {
  const uri = `at://${link.author}/app.bsky.feed.post/${link.id}`;
  const url = `https://${API_HOST}/xrpc/app.bsky.feed.getPostThread?uri=${encodeURIComponent(uri)}&depth=${depth}&parentHeight=0`;
  const { status, text } = await fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), Accept: 'application/json' },
    validateRedirectHost: stayOnApi,
    signal,
  });
  const body = parseJson(text);
  // A post (or account) it does not know is a 400, as a malformed request is.
  return { status: status === 400 && obj(body)?.error === 'NotFound' ? 404 : status, body };
}

/** The thread with its replies; when that large answer does not come, the post alone, without any. */
async function getThreadWithReplies(link: BlueskyLink, signal: AbortSignal | undefined): Promise<{ status: number; body: unknown }> {
  try {
    const answer = await getThread(link, REPLY_DEPTH, signal);
    if (answer.status < 500) return answer;
    sendLog(`🦋 [Bluesky] Replies not answered (HTTP ${answer.status}) — reading the post alone`);
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`🦋 [Bluesky] Replies not answered (${err instanceof Error ? err.message : String(err)}) — reading the post alone`);
  }
  return getThread(link, 0, signal);
}

/** Fills in the versions of the video a forward sends: the post's own, else the quoted post's. One with none is left out. */
async function findVideo(read: BlueskyRead, signal: AbortSignal | undefined): Promise<void> {
  const { post } = read;
  const video = post.media.length > 0 ? read.video : read.quoteVideo;
  if (!video) return;
  video.media.variants = await blueskyVideoVariants(video, signal);
  if (video.media.variants.length > 0) return;
  post.media = post.media.filter((item) => item !== video.media);
  post.quoteMedia = post.quoteMedia.filter((item) => item !== video.media);
}

/**
 * The post and, when `comments`, its replies; `value` null when there is none (404 for one that
 * does not exist or that no app shows). `signal` (a flow's Stop) aborts the request in flight. An
 * author who shows their posts to signed-in people only is kept to: such a post is refused.
 */
export async function readBlueskyThread(target: PostLink, { comments, signal }: SiteReadOptions): Promise<XRead<XThread>> {
  const link = parseBlueskyUrl(target.url);
  if (!link) return { status: 400, value: null };
  const { status, body } = comments ? await getThreadWithReplies(link, signal) : await getThread(link, 0, signal);
  if (status !== 200) {
    sendLog(`🦋 [Bluesky] Post ${link.id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  const answer = blueskyAnswer(body);
  if (answer.kind === 'missing') return { status: 404, value: null };
  if (answer.kind === 'signedInOnly') {
    throw new FlowUserError('flow.error.blueskySignedInOnly', { url: link.url }, `The author shows this Bluesky post to signed-in people only, and Yobi does not sign in to Bluesky: ${link.url}`);
  }
  if (answer.kind === 'unreadable') {
    throw new FlowUserError('flow.error.xPageUnreadable', { url: link.url }, 'Bluesky answered something other than a post (the site may have changed its API)');
  }
  const read = blueskyPost(answer.view);
  // The analysis is told a video is there, never shown it: its file is not asked for.
  if (!comments) await findVideo(read, signal);
  const replies = comments ? blueskyReplies(answer.thread) : [];
  sendLog(`🦋 [Bluesky] Read — ${read.post.media.length + read.post.quoteMedia.length} media, ${replies.length} reply(ies)`);
  return { status: 200, value: { focal: read.post, replies } };
}
