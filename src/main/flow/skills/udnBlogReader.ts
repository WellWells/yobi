import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { parseUdnBlogUrl, type UdnBlogLink } from '../../../shared/linkSites/udnBlogLinks';
import { isUdnMissingPage, udnCommentPage, udnPost } from './udnBlogPosts';
import type { PostLink, SiteReadOptions } from './postReader';
import { NAVIGATION_HEADERS, stayOnHosts } from './siteFetch';
import type { XPost, XThread } from './xPosts';
import type { XRead } from './xReader';

const HOST = 'blog.udn.com';
const MAX_COMMENTS = 40;
const MAX_COMMENT_PAGES = 5;

function commentPageUrl(link: UdnBlogLink, page: number): string {
  const query = new URLSearchParams({ uid: link.blog, f_ART_ID: link.number, pno: String(page) });
  return `https://${HOST}/blog/article/article_reply_ajax.jsp?${query.toString()}`;
}

async function readComments(link: UdnBlogLink, firstPage: string, signal: AbortSignal | undefined): Promise<XPost[]> {
  const first = udnCommentPage(firstPage, link.url);
  const read = [...first.comments];
  const seen = new Set(read.map((post) => post.id));
  try {
    for (let page = 1; page < Math.min(first.pageCount, MAX_COMMENT_PAGES) && read.length < MAX_COMMENTS; page++) {
      const url = commentPageUrl(link, page);
      const { status, text } = await fetchRawResponse(url, {
        headers: { 'User-Agent': userAgentForUrl(url), Accept: 'text/html, */*; q=0.01', 'X-Requested-With': 'XMLHttpRequest' },
        validateRedirectHost: stayOnHosts('udn blog', (to) => to.toLowerCase() === HOST),
        signal,
      });
      const answer = status === 200 ? udnCommentPage(text, link.url) : null;
      if (!answer || answer.pageCount === 0) {
        sendLog(`📰 [udn blog] Comments page ${page} not shown (HTTP ${status})`);
        break;
      }
      const fresh = answer.comments.filter((post) => !seen.has(post.id));
      if (fresh.length === 0) break;
      for (const post of fresh) seen.add(post.id);
      read.push(...fresh);
    }
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`📰 [udn blog] Comments unreadable: ${err instanceof Error ? err.message : String(err)}`);
  }
  return read.slice(0, MAX_COMMENTS);
}

export async function readUdnBlogThread({ url }: Pick<PostLink, 'url'>, { comments, signal }: Pick<SiteReadOptions, 'comments' | 'signal'>): Promise<XRead<XThread>> {
  const link = parseUdnBlogUrl(url);
  if (!link) return { status: 400, value: null };
  const { status, text } = await fetchRawResponse(link.url, {
    headers: { ...NAVIGATION_HEADERS, 'User-Agent': userAgentForUrl(link.url) },
    validateRedirectHost: stayOnHosts('udn blog', (to) => to.toLowerCase() === HOST),
    signal,
  });
  if (status !== 200) {
    sendLog(`📰 [udn blog] ${link.id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  if (isUdnMissingPage(text)) return { status: 404, value: null };
  const focal = udnPost(text, link);
  if (!focal) {
    sendLog(`📰 [udn blog] ${link.id}: the page holds no article the reader knows (the site may have changed its layout)`);
    return { status: 200, value: null };
  }
  const replies = comments && focal.replyCount > 0 ? await readComments(link, text, signal) : [];
  sendLog(`📰 [udn blog] Read ${focal.id} — ${focal.text.length} characters, ${focal.media.length} photo(s), ${replies.length} of ${focal.replyCount} comment(s)`);
  return { status: 200, value: { focal, replies } };
}
