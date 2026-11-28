import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { isTumblrHost } from '../../../shared/linkSites/tumblrLinks';
import { FlowUserError } from '../userError';
import type { PostLink, SiteReadOptions } from './postReader';
import { NAVIGATION_HEADERS, stayOnHosts } from './siteFetch';
import { readTumblrReplies } from './tumblrComments';
import { readTumblrPage, tumblrPost, tumblrPostBlog } from './tumblrPosts';
import type { XThread } from './xPosts';
import type { XRead } from './xReader';

/*
 * Reads a Tumblr post as a visitor, from the post's own page on www: one request, no window. A
 * blog's subdomain answers with a browser check instead, so it is never asked (`tumblrLinks.ts`).
 * The replies are not on that page: the analysis takes them from a hidden window (`tumblrComments.ts`).
 */

const stayOnTumblr = stayOnHosts('Tumblr', isTumblrHost);

/**
 * The post, with its replies when they are wanted; `value` null when there is none (404 for one
 * the site says does not exist, or a blog that does not). `signal` (a flow's Stop) ends the read.
 */
export async function readTumblrThread(link: PostLink, { comments, signal }: SiteReadOptions): Promise<XRead<XThread>> {
  const { status, text } = await fetchRawResponse(link.url, {
    headers: { 'User-Agent': userAgentForUrl(link.url), ...NAVIGATION_HEADERS },
    validateRedirectHost: stayOnTumblr,
    signal,
  });
  if (status !== 200) {
    sendLog(`📓 [Tumblr] Post ${link.id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  const page = readTumblrPage(text, link.id);
  if (page?.missing) return { status: 404, value: null };
  if (!page?.post) {
    throw new FlowUserError('flow.error.xPageUnreadable', { url: link.url }, 'Tumblr answered a page without the post (not shown to a visitor, or the site changed its page)');
  }
  const focal = tumblrPost(page.post);
  const own: PostLink = { ...link, author: tumblrPostBlog(page.post) || link.author };
  const replies = comments && focal.replyCount > 0 ? await readTumblrReplies(own, signal) : [];
  sendLog(`📓 [Tumblr] Read — ${focal.media.length + focal.quoteMedia.length} media, ${replies.length} of ${focal.replyCount} replies`);
  return { status: 200, value: { focal, replies } };
}
