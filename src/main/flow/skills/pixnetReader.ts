import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { parsePixnetUrl, type PixnetLink } from '../../../shared/linkSites/pixnetLinks';
import { isPixnetMissingPage, pixnetCommentPage, pixnetPost } from './pixnetPosts';
import type { PostLink, SiteReadOptions } from './postReader';
import { NAVIGATION_HEADERS, stayOnHosts } from './siteFetch';
import type { XPost, XThread } from './xPosts';
import type { XRead } from './xReader';

const MAX_COMMENTS = 40;
const MAX_COMMENT_PAGES = 5;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function landedOn(link: PixnetLink, finalUrl: string): PixnetLink {
  const landed = parsePixnetUrl(finalUrl);
  return landed && landed.blog === link.blog ? landed : link;
}

async function readComments(link: PixnetLink, signal: AbortSignal | undefined): Promise<XPost[]> {
  const host = new URL(link.url).hostname;
  const read: XPost[] = [];
  try {
    for (let page = 1; page <= MAX_COMMENT_PAGES && read.length < MAX_COMMENTS; page++) {
      const url = `https://${host}/blog/get-comments?postId=${link.number}&page=${page}`;
      const { status, text } = await fetchRawResponse(url, {
        headers: { 'User-Agent': userAgentForUrl(url), Accept: 'application/json' },
        validateRedirectHost: stayOnHosts('PIXNET', (to) => to.toLowerCase() === host),
        signal,
      });
      const answer = status === 200 ? pixnetCommentPage(parseJson(text), link.url) : null;
      if (!answer || answer.pageCount === 0) {
        sendLog(`🅿️ [PIXNET] Comments not shown (HTTP ${status})`);
        break;
      }
      read.push(...answer.comments);
      if (page >= answer.pageCount) break;
    }
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`🅿️ [PIXNET] Comments unreadable: ${err instanceof Error ? err.message : String(err)}`);
  }
  return read.slice(0, MAX_COMMENTS);
}

export async function readPixnetThread({ url }: Pick<PostLink, 'url'>, { comments, signal }: Pick<SiteReadOptions, 'comments' | 'signal'>): Promise<XRead<XThread>> {
  const link = parsePixnetUrl(url);
  if (!link) return { status: 400, value: null };
  const host = new URL(link.url).hostname;
  const { status, text, finalUrl } = await fetchRawResponse(link.url, {
    headers: { ...NAVIGATION_HEADERS, 'User-Agent': userAgentForUrl(link.url) },
    validateRedirectHost: stayOnHosts('PIXNET', (to) => to.toLowerCase() === host),
    signal,
  });
  if (status !== 200) {
    sendLog(`🅿️ [PIXNET] ${link.id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  if (isPixnetMissingPage(text)) return { status: 404, value: null };
  const landed = landedOn(link, finalUrl);
  const focal = pixnetPost(text, landed);
  if (!focal) {
    sendLog(`🅿️ [PIXNET] ${link.id}: the page holds no article the reader knows (the site may have changed its layout)`);
    return { status: 200, value: null };
  }
  const replies = comments && focal.replyCount > 0 ? await readComments(landed, signal) : [];
  sendLog(`🅿️ [PIXNET] Read ${focal.id} — ${focal.text.length} characters, ${focal.media.length} photo(s), ${replies.length} of ${focal.replyCount} comment(s)`);
  return { status: 200, value: { focal, replies } };
}
