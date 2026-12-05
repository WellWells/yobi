import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { isPinterestHost, parsePinterestUrl, pinterestRedirect } from '../../../shared/linkSites/pinterestLinks';
import { siteLabel } from '../../../shared/linkSites/rows';
import { FlowUserError } from '../userError';
import type { Json } from './jsonPick';
import { pinComments, pinOf, pinPost, type PinComment, type PinRead } from './pinterestPosts';
import { findPinVideo } from './pinterestVideo';
import type { PostLink, SiteReadOptions } from './postReader';
import { resolveShortLink, stayOnHosts } from './siteFetch';
import type { XPost, XThread } from './xPosts';
import type { XRead } from './xReader';

const SITE = 'https://www.pinterest.com';
const stayOnPinterest = stayOnHosts('Pinterest', isPinterestHost);
const PAGE_HANDLER = 'www/pin/[id].js';
const COMMENTS_PAGE = 50;
const MAX_REPLY_READS = 6;
const MAX_HOPS = 3;

function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function resolveShare(shareUrl: string, signal: AbortSignal | undefined): Promise<string> {
  const site = siteLabel('pinterest');
  const expired = (): FlowUserError => new FlowUserError('flow.error.shortLinkExpired', { site }, `${site} share link expired or unknown: ${shareUrl}`);
  let url = shareUrl;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    let location: string | null;
    try {
      location = await resolveShortLink(url, signal);
    } catch (err) {
      signal?.throwIfAborted();
      throw new FlowUserError('flow.error.xPageUnreadable', { url: shareUrl }, `${site} share link did not resolve: ${reasonOf(err)}`);
    }
    if (location === null) throw expired();
    const target = pinterestRedirect(location, url);
    if (target.kind === 'pin') return target.id;
    if (target.kind === 'expired') throw expired();
    if (target.kind === 'other') {
      throw new FlowUserError('flow.error.xPostUrl', { url: target.url }, `${site} share link led to a page that is not a pin: ${target.url}`);
    }
    url = target.url;
  }
  throw new FlowUserError('flow.error.xPageUnreadable', { url: shareUrl }, `${site} share link kept redirecting: ${shareUrl}`);
}

interface ResourceAnswer {
  status: number;
  body: unknown;
}

async function getResource(name: string, id: string, options: Json, signal: AbortSignal | undefined): Promise<ResourceAnswer> {
  const source = encodeURIComponent(`/pin/${id}/`);
  const data = encodeURIComponent(JSON.stringify({ options, context: {} }));
  const url = `${SITE}/resource/${name}/get/?source_url=${source}&data=${data}`;
  const { status, text } = await fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), Accept: 'application/json', 'X-Pinterest-PWS-Handler': PAGE_HANDLER },
    validateRedirectHost: stayOnPinterest,
    signal,
  });
  try {
    return { status, body: JSON.parse(text) as unknown };
  } catch {
    return { status, body: undefined };
  }
}

async function getComments(name: string, id: string, options: Json, link: string, signal: AbortSignal | undefined, parent?: XPost): Promise<PinComment[]> {
  try {
    const { status, body } = await getResource(name, id, options, signal);
    const comments = status === 200 ? pinComments(body, link, parent) : null;
    if (comments) return comments;
    sendLog(`📌 [Pinterest] ${parent ? 'Replies under a comment' : 'Comments'} of ${id} not shown (HTTP ${status})`);
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`📌 [Pinterest] ${parent ? 'Replies under a comment' : 'Comments'} of ${id} not read: ${reasonOf(err)}`);
  }
  return [];
}

async function readComments({ post, commentsId }: PinRead, signal: AbortSignal | undefined): Promise<XPost[]> {
  if (post.replyCount === 0 || !commentsId) return [];
  const comments = await getComments('UnifiedCommentsResource', post.id, {
    aggregated_pin_id: commentsId,
    comment_featured_ids: [],
    page_size: COMMENTS_PAGE,
    redux_normalize_feed: true,
    is_reversed: false,
  }, post.link, signal);
  const out: XPost[] = [];
  let reads = 0;
  for (const { post: comment, isNote } of comments) {
    out.push(comment);
    if (comment.replyCount === 0 || reads >= MAX_REPLY_READS) continue;
    reads++;
    const name = isNote ? 'DidItCommentsResource' : 'AggregatedCommentReplyFeedResource';
    const options = { isUnifiedComment: true, objectId: comment.id, redux_normalize_feed: true };
    out.push(...(await getComments(name, post.id, options, post.link, signal, comment)).map((reply) => reply.post));
  }
  return out;
}

async function findVideos({ post, videos }: PinRead, signal: AbortSignal | undefined): Promise<void> {
  for (const video of videos) {
    await findPinVideo(video, signal);
    if (video.media.variants.length > 0) continue;
    post.media = post.media.flatMap((item) => {
      if (item !== video.media) return [item];
      return item.image ? [{ ...item, kind: 'photo' as const, durationMs: 0 }] : [];
    });
  }
}

export async function readPinterestThread(target: PostLink, { comments, signal }: SiteReadOptions): Promise<XRead<XThread>> {
  const link = parsePinterestUrl(target.url);
  if (!link) return { status: 400, value: null };
  const id = link.kind === 'short' ? await resolveShare(link.url, signal) : link.id;
  const { status, body } = await getResource('PinResource', id, { id, field_set_key: 'unauth_react_main_pin' }, signal);
  const pin = status === 200 ? pinOf(body) : undefined;
  const read = pin ? pinPost(pin, id) : null;
  if (!read) {
    sendLog(`📌 [Pinterest] Pin ${id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  if (!comments) await findVideos(read, signal);
  const replies = comments ? await readComments(read, signal) : [];
  sendLog(`📌 [Pinterest] Read ${id} — ${read.post.media.length} media, ${replies.length} comment(s)`);
  return { status: 200, value: { focal: read.post, replies } };
}
