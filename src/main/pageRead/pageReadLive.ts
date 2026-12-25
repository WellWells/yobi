import { postReadsAsPage } from '../../shared/linkSites/rows';
import { parseXMediaInput } from '../../shared/xMedia';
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
import { askerLocale } from '../askerLanguage';

const POST_MAX_REPLIES = 100;
const POST_TITLE_MAX_CHARS = 100;

export interface ThreadEnvelope {
  output: string;
  subject: 'post' | 'account';
  platform: string;
  opening?: string;
  text: string;
  author: string;
  name: string;
  date: string;
  link: string;
  replyCount: string;
  photos?: string;
  preview?: string;
}

function headersFor(url: string): Record<string, string> {
  return { 'User-Agent': userAgentForUrl(url), ...NAVIGATION_HEADERS };
}

const resolveGoogleNews = createGoogleNewsResolver((url, options) => fetchRawResponse(url, { ...options, headers: headersFor(url) }));

export function pageOfThread(thread: ThreadEnvelope, url: string, readsAsPage = false): PageRead {
  const post = thread.subject === 'post';
  const replies = Number(thread.replyCount);
  const preview = post && Boolean(thread.preview);
  return {
    title: thread.text.split('\n')[0]?.slice(0, POST_TITLE_MAX_CHARS) ?? '',
    author: thread.name || thread.author,
    publishedAt: thread.date,
    text: thread.output,
    preview,
    method: 'discussion',
    siteName: thread.platform,
    truncated: false,
    selfDeclared: false,
    site: thread.platform,
    url: thread.link || url,
    complete: post && !preview && thread.text.trim().length > 0,
    images: [],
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

export const LIVE_DEPS: PageReaderDeps = {
  fetchPage: (url, signal) => fetchRawResponse(url, { headers: headersFor(url), signal }),
  fetchFile: async (url, signal) => {
    const answer = await fetchRawResponse(url, { headers: { 'User-Agent': userAgentForUrl(url) }, keepBytes: true, signal });
    return { status: answer.status, bytes: answer.bytes ?? new Uint8Array() };
  },
  renderPage: (url, signal) => pageFetchLane.runExclusive(() => loadPageResult(url, undefined, signal)),
  resolveGoogleNews,
  readPost: readPublicPost,
  locale: () => askerLocale(),
  log: sendLog,
};

export function readPageLink(url: string, signal?: AbortSignal): Promise<PageRead> {
  return withPublicWebOnly(() => readPage(url, LIVE_DEPS, signal));
}
