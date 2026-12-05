import { session } from 'electron';
import type { WebContents } from 'electron';
import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { sitePagePartition, withSitePage } from '../../sitePage';
import { offerSiteVerification, requestSiteVerification } from '../../siteVerification';
import { userAgentForUrl } from '../../userAgent';
import { readDashManifest } from '../../downloader/streamRead';
import { hostAllowlist } from '../../downloader/streamFetch';
import { siteLabel } from '../../../shared/linkSites/rows';
import {
  isRedditHost, parseRedditUrl, parseResolvedRedditUrl, redditPostUrl, type RedditLink,
} from '../../../shared/linkSites/redditLinks';
import { FlowUserError } from '../userError';
import { NAVIGATION_HEADERS, resolveShortLink, stayOnHosts } from './siteFetch';
import {
  checkPageReason, dashVariants, readRedditPage, redditPageKind, redditPost, redditReplies, type RedditPage,
} from './redditPosts';
import type { XMedia, XThread } from './xPosts';
import type { XRead } from './xReader';

const stayOnReddit = stayOnHosts('Reddit', isRedditHost);
const PASS_WAIT_MS = 25_000;
const PASSED_PROBE = `document.querySelector('shreddit-app') ? true : null`;
const VIDEO_HOSTS = hostAllowlist(['v.redd.it']);

export const CLEARED_PROBE = `(() => /(^|\\.)reddit\\.com$/.test(location.hostname) && document.readyState !== 'loading'
  && !!document.querySelector('shreddit-app'))()`;

async function isCleared(contents: WebContents): Promise<boolean> {
  return (await contents.executeJavaScript(CLEARED_PROBE, true)) === true;
}

function readerSession(): Electron.Session {
  return session.fromPartition(sitePagePartition('reddit'));
}

function getPage(url: string, signal: AbortSignal | undefined): Promise<{ status: number; text: string }> {
  return fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), ...NAVIGATION_HEADERS },
    validateRedirectHost: stayOnReddit,
    cookiesFrom: readerSession(),
    signal,
  });
}

async function passCheck(url: string, signal: AbortSignal | undefined): Promise<void> {
  const started = Date.now();
  try {
    await withSitePage('reddit', url, signal, (page) => page.waitFor(PASSED_PROBE, PASS_WAIT_MS));
    sendLog(`👽 [Reddit] The hidden window passed the check (${Date.now() - started} ms)`);
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`👽 [Reddit] The hidden window did not pass the check: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function readPage(url: string, signal: AbortSignal | undefined, interactive: boolean): Promise<{ status: number; text: string }> {
  const first = await getPage(url, signal);
  if (redditPageKind(first.text) !== 'check') return first;
  sendLog(`👽 [Reddit] ${checkPageReason(first.text)} (HTTP ${first.status}) — opening the page in a hidden window`);
  await passCheck(url, signal);
  const second = await getPage(url, signal);
  if (redditPageKind(second.text) !== 'check') return second;
  sendLog(`👽 [Reddit] Still ${checkPageReason(second.text)} after the hidden window — ${interactive ? 'asking the person' : 'offering the verification window'}`);
  const request = { site: 'reddit', partition: sitePagePartition('reddit'), url, isCleared };
  if (!interactive) throw offerSiteVerification(request);
  await requestSiteVerification({ ...request, signal });
  const third = await getPage(url, signal);
  if (redditPageKind(third.text) !== 'check') return third;
  const site = siteLabel('reddit');
  throw new FlowUserError('flow.error.siteThrottled', { site }, `${site} still sent its check (${checkPageReason(third.text)}) after the verification passed: ${url}`);
}

async function resolveShare(link: RedditLink, signal: AbortSignal | undefined): Promise<RedditLink> {
  const site = siteLabel('reddit');
  let location: string | null;
  try {
    location = await resolveShortLink(link.url, signal);
  } catch (err) {
    signal?.throwIfAborted();
    throw new FlowUserError('flow.error.xPageUnreadable', { url: link.url }, `Reddit share link did not resolve: ${err instanceof Error ? err.message : String(err)}`);
  }
  const resolved = location ? new URL(location, link.url) : null;
  const target = resolved ? parseResolvedRedditUrl(resolved.toString()) : null;
  if (target) return target;
  if (!resolved || /^\/(?:r\/[^/]+\/?)?$/.test(resolved.pathname)) {
    throw new FlowUserError('flow.error.shortLinkExpired', { site }, `Reddit share link expired or unknown: ${link.url}`);
  }
  throw new FlowUserError('flow.error.xPostUrl', { url: resolved.toString() }, `Reddit share link led to a page that is not a post: ${resolved.toString()}`);
}

async function mediaOf(page: RedditPage, signal: AbortSignal | undefined): Promise<XMedia[]> {
  const { media } = page;
  if (media.kind === 'images') return media.items;
  if (media.kind !== 'video') return [];
  if (media.variants.length > 0) {
    const [top] = media.variants;
    return [{ kind: 'video', image: media.poster, width: top.width, height: top.height, durationMs: media.durationMs, variants: media.variants }];
  }
  try {
    const manifest = await readDashManifest(`https://v.redd.it/${media.videoId}/DASHPlaylist.mpd`, { isAllowedHost: VIDEO_HOSTS, ...(signal ? { signal } : {}) });
    const variants = dashVariants(manifest, siteLabel('reddit'));
    if (variants.length === 0) {
      sendLog(`👽 [Reddit] Video ${media.videoId} has no H.264 rendition`);
      return [];
    }
    const [top] = variants;
    const kind = variants.some((v) => v.stream?.audio) ? 'video' : 'gif';
    return [{ kind, image: media.poster, width: top.width, height: top.height, durationMs: Math.round(manifest.durationS * 1_000), variants }];
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`👽 [Reddit] Video ${media.videoId} unreadable: ${err instanceof Error ? err.message : String(err)}`);
    return [];
  }
}

export async function readRedditThread(
  url: string,
  { comments, signal, interactive = false }: { comments: boolean; signal?: AbortSignal; interactive?: boolean },
): Promise<XRead<XThread>> {
  const parsed = parseRedditUrl(url);
  if (!parsed) return { status: 400, value: null };
  const link = parsed.kind === 'short' ? await resolveShare(parsed, signal) : parsed;
  const pageUrl = redditPostUrl(link.id);
  const { status, text } = await readPage(pageUrl, signal, interactive);
  const kind = redditPageKind(text);
  if (kind === 'gated') {
    throw new FlowUserError('flow.error.redditSignIn', {}, `Reddit shows this post to signed-in accounts only (18+ or quarantined): ${pageUrl}`);
  }
  const page = kind === 'post' ? readRedditPage(text) : null;
  if (!page) {
    sendLog(`👽 [Reddit] No post on the page (HTTP ${status}): ${pageUrl}`);
    return { status: status >= 400 ? status : 200, value: null };
  }
  const media = await mediaOf(page, signal);
  const focal = redditPost(page, media);
  const replies = comments ? redditReplies(page) : [];
  sendLog(`👽 [Reddit] Read ${page.community} ${page.id} (${page.postType}) — ${media.length} media, ${replies.length} comment(s)`);
  return { status: 200, value: { focal, replies } };
}
