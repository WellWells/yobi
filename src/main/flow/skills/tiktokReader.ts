import { session } from 'electron';
import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { siteLabel } from '../../../shared/linkSites/rows';
import {
  isTikTokHost, parseResolvedTikTokUrl, parseTikTokUrl, tiktokPageUrl, type TikTokLink,
} from '../../../shared/linkSites/tiktokLinks';
import { FlowUserError } from '../userError';
import { NAVIGATION_HEADERS, resolveShortLink, stayOnHosts } from './siteFetch';
import { readTikTokComments, readTikTokPage, solveTikTokChallenge, tiktokPost, type TikTokPage } from './tiktokPosts';
import type { XPost, XThread } from './xPosts';
import type { XRead } from './xReader';

const PARTITION = 'tiktok-reader';
const ORIGIN = 'https://www.tiktok.com';
const COOKIE_URL = `${ORIGIN}/`;
const CHALLENGE_COOKIE_S = 120;

const MAX_COMMENT_PAGES = 2;
const MAX_COMMENTS = 40;

const stayOnTikTok = stayOnHosts('TikTok', isTikTokHost);

function readerSession(): Electron.Session {
  return session.fromPartition(PARTITION);
}

async function getPage(url: string, signal: AbortSignal | undefined): Promise<{ status: number; text: string }> {
  return fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), ...NAVIGATION_HEADERS },
    validateRedirectHost: stayOnTikTok,
    cookiesFrom: readerSession(),
    signal,
  });
}

async function readPage(url: string, signal: AbortSignal | undefined): Promise<{ status: number; page: TikTokPage | null }> {
  const first = await getPage(url, signal);
  const page = readTikTokPage(first.text);
  if (page) return { status: first.status, page };
  const answer = solveTikTokChallenge(first.text);
  if (!answer) return { status: first.status, page: null };
  const cookies = readerSession().cookies;
  const expirationDate = Math.floor(Date.now() / 1_000) + CHALLENGE_COOKIE_S;
  for (const { name, value } of answer) {
    await cookies.set({ url: COOKIE_URL, domain: '.tiktok.com', path: '/', name, value, secure: true, expirationDate });
  }
  try {
    const second = await getPage(url, signal);
    sendLog(`🎵 [TikTok] Answered the page's challenge (HTTP ${second.status})`);
    return { status: second.status, page: readTikTokPage(second.text) };
  } finally {
    for (const { name } of answer) await cookies.remove(COOKIE_URL, name).catch(() => {});
  }
}

async function cookieHeader(url: string): Promise<string> {
  const cookies = await readerSession().cookies.get({ url });
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

async function withFetchHeaders(post: XPost, url: string): Promise<void> {
  for (const media of post.media) {
    for (const variant of media.variants) {
      const cookie = await cookieHeader(variant.url);
      variant.headers = {
        'User-Agent': userAgentForUrl(url),
        Referer: COOKIE_URL,
        ...(cookie ? { Cookie: cookie } : {}),
      };
    }
  }
}

async function readComments(id: string, link: string, signal: AbortSignal | undefined): Promise<XPost[]> {
  const out: XPost[] = [];
  const seen = new Set<string>();
  let cursor = 0;
  for (let pageIndex = 0; pageIndex < MAX_COMMENT_PAGES && out.length < MAX_COMMENTS; pageIndex++) {
    const url = `${ORIGIN}/api/comment/list/?aid=1988&aweme_id=${id}&count=20&cursor=${cursor}`;
    const { status, text } = await fetchRawResponse(url, {
      headers: { 'User-Agent': userAgentForUrl(url), Accept: 'application/json, text/plain, */*' },
      validateRedirectHost: stayOnTikTok,
      cookiesFrom: readerSession(),
      signal,
    });
    if (status >= 400) break;
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      break;
    }
    const page = readTikTokComments(body, link);
    for (const comment of page.comments) {
      if (seen.has(comment.id)) continue;
      seen.add(comment.id);
      out.push(comment);
    }
    if (page.next === null) break;
    cursor = page.next;
  }
  return out.slice(0, MAX_COMMENTS);
}

async function resolveShare(link: TikTokLink, signal: AbortSignal | undefined): Promise<TikTokLink> {
  const site = siteLabel('tiktok');
  let location: string | null;
  try {
    location = await resolveShortLink(link.url, signal);
  } catch (err) {
    signal?.throwIfAborted();
    throw new FlowUserError('flow.error.xPageUnreadable', { url: link.url }, `TikTok share link did not resolve: ${err instanceof Error ? err.message : String(err)}`);
  }
  const target = location ? parseResolvedTikTokUrl(new URL(location, link.url).toString()) : null;
  if (target) return target;
  const home = location !== null && /^\/?$/.test(new URL(location, link.url).pathname);
  if (location === null || home) {
    throw new FlowUserError('flow.error.shortLinkExpired', { site }, `TikTok share link expired or unknown: ${link.url}`);
  }
  throw new FlowUserError('flow.error.xPostUrl', { url: location }, `TikTok share link led to a page that is not a post: ${location}`);
}

export async function readTikTokThread(
  url: string,
  { comments, signal }: { comments: boolean; signal?: AbortSignal },
): Promise<XRead<XThread>> {
  const parsed = parseTikTokUrl(url);
  if (!parsed) return { status: 400, value: null };
  const link = parsed.kind === 'short' ? await resolveShare(parsed, signal) : parsed;
  const pageUrl = tiktokPageUrl(link.id, link.author);
  const { status, page } = await readPage(pageUrl, signal);
  if (!page) return { status: status >= 400 ? status : 200, value: null };
  if (!page.item) {
    sendLog(`🎵 [TikTok] No post on the page (status ${page.statusCode}): ${pageUrl}`);
    return { status: 404, value: null };
  }
  const focal = tiktokPost(page.item);
  await withFetchHeaders(focal, pageUrl);
  const replies = comments
    ? await readComments(focal.id, focal.link, signal).catch((err: unknown) => {
      signal?.throwIfAborted();
      sendLog(`🎵 [TikTok] Comments unreadable: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    })
    : [];
  sendLog(`🎵 [TikTok] Read — ${focal.media.length} media, ${replies.length} comment(s)`);
  return { status: 200, value: { focal, replies } };
}
