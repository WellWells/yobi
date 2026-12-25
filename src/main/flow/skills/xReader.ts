import { sendLog } from '../../helpers';
import { getSiteAccountStatus } from '../../siteAccounts';
import { FlowUserError } from '../userError';
import { signedInOnlyError } from './readAccess';
import type { XGraphqlResult } from './xSsr';
import { readSignedInXPage, readVisitorXPage } from './xPageWindow';
import {
  hasTrendingTimeline, isHiddenPost, isMissingOnX, postLink, readProfilePosts, readSearchPosts, readThread, readTrends,
  type XPost, type XThread, type XTrend,
} from './xPosts';

export interface XRead<T> {
  status: number;
  value: T | null;
}

export class XSignInRequiredError extends Error {
  constructor(what = 'Searching X') {
    super(`${what} needs an X sign-in (Settings › Connectors › X). Reading an account's posts or a post's replies works without one.`);
    this.name = 'XSignInRequiredError';
  }
}

interface PageRead<T> extends XRead<T> {
  signedIn: boolean;
}

async function readPublicPage<T>(url: string, wanted: string, pick: (results: XGraphqlResult[]) => T | null, signal?: AbortSignal): Promise<PageRead<T>> {
  const page = await readVisitorXPage(url, (results) => pick(results) !== null || isMissingOnX(results, wanted), signal);
  const value = pick(page.results);
  if (value === null && isMissingOnX(page.results, wanted)) return { status: 404, value, signedIn: false };
  if (value === null) sendLog(`🐦 [Flow] X: the public page held nothing readable (HTTP ${page.status}; page called: ${page.operations.join(', ') || 'no GraphQL'}) — ${url}`);
  const limited = value === null && page.operations.some((operation) => operation.endsWith(':429'));
  return { status: limited ? 429 : page.status, value, signedIn: false };
}

async function readXPage<T>(
  url: string,
  wanted: string,
  pick: (results: XGraphqlResult[]) => T | null,
  signal?: AbortSignal,
  signedIn = true,
): Promise<PageRead<T>> {
  if (signedIn && await getSiteAccountStatus('x').catch(() => false)) {
    try {
      const page = await readSignedInXPage(url, (results) => pick(results) !== null, undefined, signal);
      const value = pick(page.results);
      if (value !== null) {
        sendLog(`🐦 [Flow] X: read signed in — ${url} (${page.results.length} result(s))`);
        return { status: page.status, value, signedIn: true };
      }
      sendLog(`🐦 [Flow] X: the signed-in page held nothing readable (HTTP ${page.status}, ${page.results.length} result(s); page called: ${page.operations.join(', ') || 'no GraphQL'}) — reading the public page instead`);
    } catch (err) {
      signal?.throwIfAborted();
      sendLog(`🐦 [Flow] X: signed-in read failed: ${err instanceof Error ? err.message : String(err)} — reading the public page instead`);
    }
  }
  return readPublicPage(url, wanted, pick, signal);
}

export async function readAccountPosts(handle: string, limit = Number.POSITIVE_INFINITY): Promise<XRead<XPost[]>> {
  const page = await readXPage(`https://x.com/${handle}`, handle, (results) => readProfilePosts(results, handle));
  if (!page.value) return { status: page.status, value: null };
  const posts = page.value
    .map(({ post }) => (post.author ? post : { ...post, author: handle, link: postLink(handle, post.id) }))
    .filter((post) => !post.isRepost && post.author.toLowerCase() === handle.toLowerCase())
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit);
  return { status: page.status, value: posts };
}

const HIDDEN = 'hidden';

function hiddenPostError(url: string, readSignedIn: boolean, allowed: boolean): FlowUserError {
  if (readSignedIn) {
    return new FlowUserError('flow.error.xPostHidden', { url }, `X does not show this post to the signed-in account (a protected account it does not follow, or an age-restricted or withheld post): ${url}`);
  }
  if (!allowed) return signedInOnlyError('x', url);
  return new FlowUserError('flow.error.xSignInRequired', {}, `X shows this post only signed in (a protected account, or an age-restricted or withheld post): ${url}`);
}

export async function readPostThread(ref: { author: string; id: string }, signal?: AbortSignal, signedIn = true): Promise<XRead<XThread>> {
  const url = postLink(ref.author, ref.id);
  const pick = (results: XGraphqlResult[]): XThread | typeof HIDDEN | null =>
    readThread(results, ref.id) ?? (isHiddenPost(results, ref.id) ? HIDDEN : null);
  const page = await readXPage(url, ref.id, pick, signal, signedIn);
  if (page.value === HIDDEN) throw hiddenPostError(url, page.signedIn, signedIn);
  return { status: page.status, value: page.value };
}

async function readSearchPage(url: string): Promise<XPost[]> {
  const page = await readSignedInXPage(url, (results) => readSearchPosts(results) !== null);
  const posts = readSearchPosts(page.results);
  if (!posts) {
    throw new Error(`X search returned nothing readable (HTTP ${page.status}; page called: ${page.operations.join(', ') || 'no GraphQL'})`);
  }
  return posts;
}

export async function searchXPosts(query: string): Promise<XPost[]> {
  if (!(await getSiteAccountStatus('x').catch(() => false))) throw new XSignInRequiredError();
  const posts = await readSearchPage(`https://x.com/search?q=${encodeURIComponent(query)}&src=typed_query&f=live`);
  sendLog(`🐦 X: searched "${query}" — ${posts.length} post(s)`);
  return posts;
}

export async function readTrendPosts(trend: XTrend): Promise<XPost[]> {
  return readSearchPage(trend.link);
}

const TRENDS_URL = 'https://x.com/explore/tabs/trending';

const TRENDS_QUERIES = /\/i\/api\/graphql\/[^/]+\/(?:GenericTimelineById|ExplorePage)(?:\?|$)/;

export async function readXTrends(): Promise<XTrend[]> {
  if (!(await getSiteAccountStatus('x').catch(() => false))) throw new XSignInRequiredError('Reading X trends');
  const page = await readSignedInXPage(TRENDS_URL, hasTrendingTimeline, TRENDS_QUERIES);
  const trends = readTrends(page.results);
  if (!trends) {
    throw new Error(`X trends page held no trend (HTTP ${page.status}; page called: ${page.operations.join(', ') || 'no GraphQL'})`);
  }
  sendLog(`🐦 X: read ${trends.length} trend(s)`);
  return trends;
}

export { formatPostTime } from './xPosts';
