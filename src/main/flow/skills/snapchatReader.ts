import { setTimeout as wait } from 'node:timers/promises';
import { sendLog } from '../../helpers';
import { getLangCache, t } from '../../i18n';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { isSnapchatHost, parseSnapchatUrl, snapchatSpotlightUrl } from '../../../shared/linkSites/snapchatLinks';
import { FlowUserError } from '../userError';
import type { PostLink, SiteReadOptions } from './postReader';
import { NAVIGATION_HEADERS, stayOnHosts } from './siteFetch';
import { snapchatCommentPage, snapchatCommentsUrl, snapchatPageComments } from './snapchatComments';
import type { SnapchatComment, SnapchatCommentPage } from './snapchatComments';
import { readSnapchatPage, snapchatPost } from './snapchatPosts';
import type { XPost, XThread } from './xPosts';
import type { XRead } from './xReader';

const stayOnSnapchat = stayOnHosts('Snapchat', isSnapchatHost);

const COMMENT_PAGES = 3;
const REPLY_THREADS = 3;
const REQUEST_PAUSE_MS = 300;

async function commentPage(url: string, postLink: string, signal: AbortSignal | undefined, parent?: SnapchatComment): Promise<SnapchatCommentPage> {
  const { status, text } = await fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), Accept: 'application/json' },
    validateRedirectHost: stayOnSnapchat,
    signal,
  });
  const page = status === 200 ? snapchatCommentPage(JSON.parse(text), postLink, parent) : null;
  if (!page) throw new Error(`the comments API answered HTTP ${status}`);
  return page;
}

async function upToFailure(what: string, signal: AbortSignal | undefined, read: () => Promise<void>): Promise<boolean> {
  try {
    await read();
    return true;
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`👻 [Snapchat] ${what} unreadable: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

async function readComments(id: string, postLink: string, signal: AbortSignal | undefined): Promise<XPost[]> {
  const comments: SnapchatComment[] = [];
  const answered = await upToFailure('Comments', signal, async () => {
    let cursor = '';
    for (let pageIndex = 0; pageIndex < COMMENT_PAGES; pageIndex++) {
      if (pageIndex > 0) await wait(REQUEST_PAUSE_MS, undefined, { signal });
      const page = await commentPage(snapchatCommentsUrl(id, { cursor }), postLink, signal);
      const known = new Set(comments.map(({ post }) => post.id));
      comments.push(...page.comments.filter(({ post }) => !known.has(post.id)));
      cursor = page.cursor;
      if (!cursor) return;
    }
  });
  if (!answered) return comments.map(({ post }) => post);
  const replies = new Map<string, XPost[]>();
  const threads = comments.filter((comment) => comment.replies > 0)
    .sort((a, b) => b.post.likeCount - a.post.likeCount)
    .slice(0, REPLY_THREADS);
  await upToFailure('Replies', signal, async () => {
    for (const parent of threads) {
      await wait(REQUEST_PAUSE_MS, undefined, { signal });
      const page = await commentPage(snapchatCommentsUrl(id, { parent: parent.key }), postLink, signal, parent);
      replies.set(parent.post.id, page.comments.map(({ post }) => post));
    }
  });
  return comments.flatMap(({ post }) => [post, ...(replies.get(post.id) ?? [])]);
}

export async function readSnapchatThread(link: PostLink, { comments, signal }: SiteReadOptions): Promise<XRead<XThread>> {
  const spotlight = parseSnapchatUrl(link.url);
  if (!spotlight) return { status: 400, value: null };
  const { id } = spotlight;
  const url = snapchatSpotlightUrl(id);
  const { status, text } = await fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), ...NAVIGATION_HEADERS },
    validateRedirectHost: stayOnSnapchat,
    signal,
  });
  if (status !== 200) {
    sendLog(`👻 [Snapchat] Spotlight ${id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  const page = readSnapchatPage(text, id);
  if (page.missing) {
    sendLog(`👻 [Snapchat] No Spotlight ${id}`);
    return { status: 404, value: null };
  }
  const strings = getLangCache();
  const focal = snapchatPost(page, id, {
    description: (said) => t(strings, 'snapchat.siteDescription', { text: said }),
    transcript: (said) => t(strings, 'snapchat.transcript', { text: said }),
  }, { transcript: comments });
  if (!focal) {
    throw new FlowUserError('flow.error.xPageUnreadable', { url: link.url }, 'Snapchat answered a page with no Spotlight in it (the site may have changed it)');
  }
  let replies: XPost[] = [];
  if (comments && focal.replyCount > 0) {
    replies = await readComments(id, focal.link, signal);
    if (replies.length === 0) replies = snapchatPageComments(page.posting, focal.link);
  }
  sendLog(`👻 [Snapchat] Read — ${focal.media.length} media, ${replies.length} comment(s)`);
  return { status: 200, value: { focal, replies } };
}
