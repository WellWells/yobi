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

/*
 * Reads a LinkedIn post signed out, from the page a visitor gets: one request, and for a shared
 * document its page lists. The page holds the first comments only (ten at most; the rest are for an
 * account), so `replies` is always a few of `replyCount`. LinkedIn turns away an address it takes
 * for a robot with a status of its own (999): such a read is passed on as it is, never retried. A
 * post its author shows to members only answers a visitor with the sign-up page.
 */

const stayOnLinkedIn = stayOnHosts('LinkedIn', isLinkedInHost);

/** The sign-in, the wall and the check a visitor may be sent to instead of the post. */
const WALL_PATH = /^\/(?:authwall|login|uas|checkpoint|signup)(?:\/|$)/;

function wallPath(finalUrl: string): boolean {
  try {
    return WALL_PATH.test(new URL(finalUrl).pathname);
  } catch {
    return false;
  }
}

/** Adds what a document post shares: its pages as pictures, and for an analysis their words. */
async function withDocument(page: LinkedInPage, comments: boolean, signal: AbortSignal | undefined): Promise<string> {
  const { post, document: doc } = page;
  if (!doc) return '';
  const { media, text } = await readDocumentPages(doc, comments, signal);
  (page.reshare ? post.quoteMedia : post.media).push(...media);
  post.image ||= media[0]?.image ?? '';
  // How many pages the document really has, where not all of them are here.
  if (doc.pageCount > media.length && media.length > 0) {
    post.text = [post.text, `(${media.length}/${doc.pageCount})`].filter(Boolean).join('\n\n');
  }
  return text ? `DOCUMENT TEXT (by page):\n${text}` : '';
}

/**
 * The post with the comments its page shows; `value` null when there is none (404 for one that does
 * not exist or was removed). `signal` (a flow's Stop) aborts the request in flight.
 */
export async function readLinkedInThread({ url }: PostLink, { comments, signal }: SiteReadOptions): Promise<XRead<XThread>> {
  const link = parseLinkedInUrl(url);
  if (!link) return { status: 400, value: null };
  const { status, text, finalUrl } = await fetchRawResponse(link.url, {
    headers: { ...NAVIGATION_HEADERS, 'User-Agent': userAgentForUrl(link.url) },
    validateRedirectHost: stayOnLinkedIn,
    signal,
  });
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
  // For the analysis alone: a forward's caption is what the person wrote.
  if (comments && words.length > 0) focal.text = [focal.text, ...words].filter(Boolean).join('\n\n');
  const replies = comments ? page.comments : [];
  sendLog(`💼 [LinkedIn] Read — ${focal.media.length + focal.quoteMedia.length} media, ${replies.length} of ${focal.replyCount} comment(s)`);
  return { status: 200, value: { focal, replies } };
}
