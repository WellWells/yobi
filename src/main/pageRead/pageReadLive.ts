/**
 * `readPage` over the real network. Always public web only, on the desktop too: the link can come
 * from a model reading a page, and nothing here has a reason to reach the user's own network. Post
 * sites read as a visitor for the same reason: `x_thread` with no sign-in in its config.
 */
import { postReadsAsPage } from '../../shared/linkSites/rows';
import { parseXMediaInput } from '../../shared/xMedia';
import { config } from '../config';
import { mediaReferer } from '../flow/skills/mediaReferer';
import { NAVIGATION_HEADERS } from '../flow/skills/siteFetch';
import { execXThread } from '../flow/skills/x';
import { pageFetchLane } from '../flow/lanes';
import { sendLog } from '../helpers';
import { withPublicWebOnly } from '../net/publicWebScope';
import { fetchRawResponse, loadPageResult } from '../pageLoader';
import { userAgentForUrl } from '../userAgent';
import { createGoogleNewsResolver } from './googleNewsLink';
import { readPage, type PageRead, type PageReaderDeps } from './pageReader';

/** As many as a thread's page tends to hold; the text is capped after that like any other page. */
const POST_MAX_REPLIES = 100;
const POST_TITLE_MAX_CHARS = 100;

export interface ThreadEnvelope {
  output: string;
  subject: 'post' | 'account';
  platform: string;
  /** The post's own opening block (an App Store app's card); absent for most posts. */
  opening?: string;
  text: string;
  author: string;
  name: string;
  date: string;
  link: string;
  replyCount: string;
  /** The post's own pictures, one address per line. */
  photos?: string;
}

function headersFor(url: string): Record<string, string> {
  return { 'User-Agent': userAgentForUrl(url), ...NAVIGATION_HEADERS };
}

const resolveGoogleNews = createGoogleNewsResolver((url, options) => fetchRawResponse(url, { ...options, headers: headersFor(url) }));

/** `readsAsPage`: a site that was a page read before it had a row keeps its pictures in a page forward. */
export function pageOfThread(thread: ThreadEnvelope, url: string, readsAsPage = false): PageRead {
  const post = thread.subject === 'post';
  const replies = Number(thread.replyCount);
  return {
    title: thread.text.split('\n')[0]?.slice(0, POST_TITLE_MAX_CHARS) ?? '',
    author: thread.name || thread.author,
    publishedAt: thread.date,
    text: thread.output,
    preview: false,
    method: 'discussion',
    siteName: thread.platform,
    truncated: false,
    selfDeclared: false,
    site: thread.platform,
    url: thread.link || url,
    // A post with nothing written on it is all media; a profile is a list of posts.
    complete: post && thread.text.trim().length > 0,
    images: [],
    // A chat fetches these addresses itself, and cannot send the `Referer` some hosts ask for.
    ...(post && readsAsPage ? { images: (thread.photos ?? '').split('\n').filter((photo) => photo && mediaReferer(photo) === null) } : {}),
    ...(post ? { mainText: [thread.opening, thread.text].filter(Boolean).join('\n\n') } : {}),
    ...(post && Number.isFinite(replies) ? { replyCount: replies } : {}),
  };
}

async function readPublicPost(url: string, signal?: AbortSignal): Promise<PageRead | null> {
  const link = parseXMediaInput(url);
  if (!link) return null;
  const thread = JSON.parse(await execXThread({ url, maxReplies: String(POST_MAX_REPLIES) }, signal)) as ThreadEnvelope;
  return pageOfThread(thread, url, postReadsAsPage(link.source));
}

const LIVE_DEPS: PageReaderDeps = {
  fetchPage: (url, signal) => fetchRawResponse(url, { headers: headersFor(url), signal }),
  fetchFile: async (url, signal) => {
    const answer = await fetchRawResponse(url, { headers: { 'User-Agent': userAgentForUrl(url) }, keepBytes: true, signal });
    return { status: answer.status, bytes: answer.bytes ?? new Uint8Array() };
  },
  renderPage: (url, signal) => pageFetchLane.runExclusive(() => loadPageResult(url, undefined, signal)),
  resolveGoogleNews,
  readPost: readPublicPost,
  locale: () => config.locale,
  log: sendLog,
};

export function readPageLink(url: string, signal?: AbortSignal): Promise<PageRead> {
  return withPublicWebOnly(() => readPage(url, LIVE_DEPS, signal));
}
