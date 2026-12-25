import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { isLinkedInHost, parseLinkedInUrl } from '../../../shared/linkSites/linkedInLinks';
import { FlowUserError } from '../userError';
import { readDocumentPages } from './linkedInDocument';
import { linkedInPage, type LinkedInPage } from './linkedInPosts';
import type { PostLink, SiteReadOptions } from './postReader';
import { NAVIGATION_HEADERS, stayOnHosts } from './siteFetch';
import type { XThread } from './xPosts';
import type { XRead } from './xReader';

const stayOnLinkedIn = stayOnHosts('LinkedIn', isLinkedInHost);

const WALL_PATH = /^\/(?:authwall|login|uas|checkpoint|signup)(?:\/|$)/;

function wallPath(finalUrl: string): boolean {
  try {
    return WALL_PATH.test(new URL(finalUrl).pathname);
  } catch {
    return false;
  }
}

async function withDocument(page: LinkedInPage, comments: boolean, signal: AbortSignal | undefined): Promise<string> {
  const { post, document: doc } = page;
  if (!doc) return '';
  const { media, text } = await readDocumentPages(doc, comments, signal);
  (page.reshare ? post.quoteMedia : post.media).push(...media);
  post.image ||= media[0]?.image ?? '';
  if (doc.pageCount > media.length && media.length > 0) {
    post.text = [post.text, `(${media.length}/${doc.pageCount})`].filter(Boolean).join('\n\n');
  }
  return text ? `DOCUMENT TEXT (by page):\n${text}` : '';
}

const OTHER_FORM_RETRIES = 2;

async function postPage(url: string, signal: AbortSignal | undefined): ReturnType<typeof fetchRawResponse> {
  const ask = (): ReturnType<typeof fetchRawResponse> => fetchRawResponse(url, {
    headers: { ...NAVIGATION_HEADERS, 'User-Agent': userAgentForUrl(url) },
    validateRedirectHost: stayOnLinkedIn,
    signal,
  });
  let answer = await ask();
  for (let again = 0; again < OTHER_FORM_RETRIES; again += 1) {
    if (answer.status !== 200 || wallPath(answer.finalUrl) || /<article[\s>]/.test(answer.text)) break;
    sendLog('💼 [LinkedIn] Got the new page form — asking again');
    answer = await ask();
  }
  return answer;
}

export async function readLinkedInThread({ url }: PostLink, { comments, signal }: SiteReadOptions): Promise<XRead<XThread>> {
  const link = parseLinkedInUrl(url);
  if (!link) return { status: 400, value: null };
  const { status, text, finalUrl } = await postPage(link.url, signal);
  if (status !== 200) {
    sendLog(`💼 [LinkedIn] Post ${link.id} not shown (HTTP ${status})`);
    return { status, value: null };
  }
  if (wallPath(finalUrl)) {
    throw new FlowUserError('flow.error.linkedInSignIn', { url: link.url }, `LinkedIn sent a visitor to its sign-up page instead of the post (HTTP 401 to a visitor): ${link.url}`);
  }
  const page = linkedInPage(text, link);
  if (!page) {
    throw new FlowUserError('flow.error.xPageUnreadable', { url: link.url }, 'LinkedIn answered a page without a post (the site may have changed it)');
  }
  const words = [
    await withDocument(page, comments, signal),
    page.transcript ? `VIDEO TRANSCRIPT:\n${page.transcript}` : '',
  ].filter(Boolean);
  const focal = page.post;
  if (comments && words.length > 0) focal.text = [focal.text, ...words].filter(Boolean).join('\n\n');
  const replies = comments ? page.comments : [];
  sendLog(`💼 [LinkedIn] Read — ${focal.media.length + focal.quoteMedia.length} media, ${replies.length} of ${focal.replyCount} comment(s)`);
  return { status: 200, value: { focal, replies } };
}
