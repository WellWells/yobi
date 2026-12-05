import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { getSiteAccountStatus, siteSession } from '../../siteAccounts';
import { userAgentForUrl } from '../../userAgent';
import {
  facebookStoryLink, facebookVideoLink, isFacebookHost, parseFacebookUrl, type FacebookRef, type FacebookStoryRef,
} from '../../../shared/facebookLinks';
import { FlowUserError } from '../userError';
import {
  ALL_COMMENTS, COMMENTS_QUERY, commentsRequestBody, isQueryError, readBundleUrls, readCommentPage, readCommentsQuery, readPageTokens,
  unknownProviders, type CommentsQuery,
} from './facebookComments';
import {
  photoPostId, postPhotoIds, readFacebookPage, readPhotoLinkPage, readPhotoPage, readPostPage, readVideoPage, type FacebookRead,
} from './facebookPosts';
import { readStoryBucket, storyBucketPost } from './facebookStories';
import type { Json } from './jsonPick';
import { notForOthersError, signedInOnlyError } from './readAccess';
import { NAVIGATION_HEADERS, stayOnHosts } from './siteFetch';
import type { XPost, XThread } from './xPosts';
import type { XRead } from './xReader';

const ORIGIN = 'https://www.facebook.com';
const GRAPHQL_URL = `${ORIGIN}/api/graphql/`;

const MAX_COMMENTS = 40;
const MAX_COMMENT_PAGES = 6;
const MAX_PHOTO_PAGES = 10;
const MAX_BUNDLES = 40;

const QUERY_MISS_RETRY_MS = 10 * 60_000;

let commentsQuery: CommentsQuery | null = null;
let queryMissUntil = 0;
let fallbackMissUntil = 0;

export function resetFacebookCommentsQuery(): void {
  commentsQuery = null;
  queryMissUntil = 0;
  fallbackMissUntil = 0;
}

const stayOnFacebook = stayOnHosts('Facebook', isFacebookHost);

export const FACEBOOK_PAGE_MAX_BYTES = 32 * 1_048_576;

async function page(url: string, signedIn: boolean, signal: AbortSignal | undefined): Promise<{ status: number; text: string; finalUrl: string }> {
  return fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), ...NAVIGATION_HEADERS },
    maxBytes: FACEBOOK_PAGE_MAX_BYTES,
    validateRedirectHost: stayOnFacebook,
    ...(signedIn ? { cookiesFrom: siteSession('facebook') } : {}),
    signal,
  });
}

async function queryInBundles(html: string, signal: AbortSignal | undefined): Promise<CommentsQuery | null> {
  for (const url of readBundleUrls(html).slice(0, MAX_BUNDLES)) {
    try {
      const { status, text } = await fetchRawResponse(url, { headers: { 'User-Agent': userAgentForUrl(url) }, signal });
      const query = status < 400 ? readCommentsQuery(text) : null;
      if (query) return query;
    } catch {
      signal?.throwIfAborted();
    }
  }
  return null;
}

async function findCommentsQuery(html: string, fallbackUrl: string, signal: AbortSignal | undefined): Promise<CommentsQuery | null> {
  if (commentsQuery) return commentsQuery;
  let query: CommentsQuery | null = null;
  let ownMissed = false;
  if (Date.now() >= queryMissUntil) {
    query = await queryInBundles(html, signal);
    ownMissed = !query;
  }
  if (!query && fallbackUrl && Date.now() >= fallbackMissUntil) {
    const fallback = await page(fallbackUrl, false, signal).catch(() => {
      signal?.throwIfAborted();
      return null;
    });
    if (fallback && fallback.status < 400) query = await queryInBundles(fallback.text, signal);
    if (!query) fallbackMissUntil = Date.now() + QUERY_MISS_RETRY_MS;
  }
  if (ownMissed && !query) queryMissUntil = Date.now() + QUERY_MISS_RETRY_MS;
  commentsQuery = query;
  const unknown = query ? unknownProviders(query) : [];
  if (unknown.length) sendLog(`📘 [Facebook] The comments query asks for variables Yobi has no value for, sent as false: ${unknown.join(', ')}`);
  return query;
}

async function signedInUser(): Promise<string> {
  const cookies = await siteSession('facebook').cookies.get({ url: `${ORIGIN}/`, name: 'c_user' });
  return cookies[0]?.value ?? '0';
}

interface CommentsSource {
  html: string;
  feedbackId: string;
  postLink: string;
  fallbackUrl: string;
}

async function readComments(source: CommentsSource, signedIn: boolean, signal: AbortSignal | undefined): Promise<XPost[]> {
  const { html, feedbackId, postLink } = source;
  const tokens = readPageTokens(html);
  if (!feedbackId || !tokens.lsd) return [];
  const query = await findCommentsQuery(html, source.fallbackUrl, signal);
  if (!query) {
    sendLog('📘 [Facebook] The comments query was not in the page\'s bundles — reading the post without comments');
    return [];
  }
  const user = signedIn ? await signedInUser() : '0';
  const out: XPost[] = [];
  const seen = new Set<string>();
  let cursor = '';
  let order = ALL_COMMENTS;
  for (let pageIndex = 0; pageIndex < MAX_COMMENT_PAGES && out.length < MAX_COMMENTS; pageIndex++) {
    let text: string;
    try {
      ({ text } = await fetchRawResponse(GRAPHQL_URL, {
        headers: {
          'User-Agent': userAgentForUrl(GRAPHQL_URL),
          Accept: '*/*',
          'X-FB-LSD': tokens.lsd,
          'X-FB-Friendly-Name': COMMENTS_QUERY,
          'Sec-Fetch-Site': 'same-origin',
          'Sec-Fetch-Mode': 'cors',
          'Sec-Fetch-Dest': 'empty',
        },
        origin: ORIGIN,
        validateRedirectHost: stayOnFacebook,
        post: { contentType: 'application/x-www-form-urlencoded', body: commentsRequestBody({ query, feedbackId, cursor, tokens, user, order }) },
        ...(signedIn ? { cookiesFrom: siteSession('facebook') } : {}),
        signal,
      }));
    } catch (err) {
      signal?.throwIfAborted();
      sendLog(`📘 [Facebook] Comments page ${pageIndex + 1} unreadable: ${err instanceof Error ? err.message : String(err)}`);
      break;
    }
    const answer = readCommentPage(text, postLink);
    if (!answer) {
      if (isQueryError(text)) {
        commentsQuery = null;
        sendLog(`📘 [Facebook] The comments query was refused: ${text.slice(0, 200)}`);
      }
      break;
    }
    if (pageIndex === 0 && order && answer.comments.length === 0 && !answer.cursor) {
      order = '';
      continue;
    }
    const fresh = answer.comments.filter((c) => !seen.has(c.id));
    for (const c of fresh) seen.add(c.id);
    out.push(...fresh);
    cursor = answer.cursor;
    if (!cursor || (fresh.length === 0 && answer.comments.length > 0)) break;
  }
  return out.slice(0, MAX_COMMENTS);
}

async function readPhotoPages(ids: readonly string[], signal: AbortSignal | undefined): Promise<Map<string, Json[]>> {
  const out = new Map<string, Json[]>();
  for (const id of ids.slice(0, MAX_PHOTO_PAGES)) {
    try {
      const { status, text } = await page(`${ORIGIN}/photo/?fbid=${id}`, true, signal);
      if (status < 400) out.set(id, readPhotoPage(text, id));
    } catch (err) {
      signal?.throwIfAborted();
      sendLog(`📘 [Facebook] Photo ${id} unreadable at full size: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return out;
}

function isSignInWall(finalUrl: string, html: string): boolean {
  try {
    if (/^\/(?:login|checkpoint)(?:[/.]|$)|^\/login\.php/.test(new URL(finalUrl).pathname)) return true;
  } catch {
  }
  return html.includes('id="login_form"');
}

function isErrorRoute(html: string): boolean {
  return html.includes('"canonicalRouteName":"comet.fbweb.CometErrorRoute"');
}

function postBehindWall(finalUrl: string): FacebookRef | null {
  let next: string | null;
  try {
    next = new URL(finalUrl).searchParams.get('next');
  } catch {
    return null;
  }
  const behind = next ? parseFacebookUrl(next) : null;
  return behind && behind.kind !== 'share' && behind.kind !== 'story' ? behind : null;
}

function videoLanding(finalUrl: string): FacebookRef | null {
  const landed = parseFacebookUrl(finalUrl);
  return landed && (landed.kind === 'video' || landed.kind === 'reel') ? landed : null;
}

function unsupportedLanding(finalUrl: string): FlowUserError {
  return new FlowUserError('flow.error.xPostUrl', { url: finalUrl }, `Facebook share link led to a page that is not a post, reel or video: ${finalUrl}`);
}

interface PageRead extends XRead<XThread> {
  wall: boolean;
  unavailable?: boolean;
}

interface ReadOptions {
  comments: boolean;
  signal?: AbortSignal;
  signedIn?: boolean;
}

async function withPostText(read: FacebookRead, postId: string, signedIn: boolean, signal?: AbortSignal): Promise<FacebookRead> {
  const owner = parseFacebookUrl(read.thread.focal.link) ? new URL(read.thread.focal.link).pathname.split('/')[1] : '';
  const post = postId && owner ? parseFacebookUrl(`${ORIGIN}/${owner}/posts/${postId}/`) : null;
  if (!post) return read;
  try {
    const { status, text } = await page(post.url, signedIn, signal);
    const words = status < 400 ? readPostPage(readFacebookPage(text), post)?.thread.focal.text ?? '' : '';
    return words ? { ...read, thread: { ...read.thread, focal: { ...read.thread.focal, text: words } } } : read;
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`📘 [Facebook] The photo's post text was unreadable: ${err instanceof Error ? err.message : String(err)}`);
    return read;
  }
}

async function readWith(ref: FacebookRef, signedIn: boolean, options: ReadOptions): Promise<PageRead> {
  const { signal } = options;
  const { status, text, finalUrl } = await page(ref.url, signedIn, signal);
  const empty = (): PageRead => ({
    status,
    value: null,
    wall: status < 400 && isSignInWall(finalUrl, text),
    unavailable: status < 400 && isErrorRoute(text),
  });
  if (status >= 400) return empty();
  const target = ref.kind === 'share' ? parseFacebookUrl(finalUrl) : ref.kind === 'post' ? videoLanding(finalUrl) ?? ref : ref;
  if (!target || target.kind === 'share' || target.kind === 'story') {
    if (isSignInWall(finalUrl, text)) {
      const behind = ref.kind === 'share' ? postBehindWall(finalUrl) : null;
      return behind ? readWith(behind, signedIn, options) : empty();
    }
    throw unsupportedLanding(finalUrl);
  }
  const facebookPage = readFacebookPage(text);
  let read: FacebookRead | null;
  if (target.kind === 'post') {
    read = readPostPage(facebookPage, target);
    if (read && signedIn) {
      read = readPostPage(facebookPage, target, await readPhotoPages(postPhotoIds(facebookPage, target), signal));
    }
  } else if (target.kind === 'photo') {
    read = readPhotoLinkPage(facebookPage, target);
    if (read && !read.thread.focal.text) read = await withPostText(read, photoPostId(facebookPage, target.id), signedIn, signal);
  } else {
    read = readVideoPage(facebookPage, target);
  }
  if (!read) return empty();
  const { focal } = read.thread;
  const source: CommentsSource = {
    html: text,
    feedbackId: read.feedbackId,
    postLink: focal.link,
    fallbackUrl: target.kind === 'reel' || (target.kind === 'video' && signedIn) ? facebookVideoLink(target.id) : '',
  };
  const replies = options.comments
    ? await readComments(source, signedIn, signal).catch((err: unknown) => {
      signal?.throwIfAborted();
      sendLog(`📘 [Facebook] Comments unreadable: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    })
    : [];
  return { status, value: { focal: { ...focal, replyCount: Math.max(focal.replyCount, replies.length) }, replies }, wall: false };
}

function signInRequired(url: string, allowed: boolean): FlowUserError {
  if (!allowed) return signedInOnlyError('facebook', url);
  return new FlowUserError(
    'flow.error.facebookSignIn',
    { url },
    `This Facebook post needs a Facebook sign-in (Settings › Connectors › Facebook): ${url}`,
  );
}

function noAccess(url: string): FlowUserError {
  return new FlowUserError(
    'flow.error.facebookNoAccess',
    { url },
    `This Facebook post is not available to the signed-in account (deleted, private, or a group it is not in): ${url}`,
  );
}

async function readStories(
  ref: FacebookRef,
  story: FacebookStoryRef,
  signal: AbortSignal | undefined,
  allowed: boolean,
): Promise<XRead<XThread>> {
  if (!allowed) throw notForOthersError('facebook', ref.url);
  const signInFirst = (): FlowUserError => new FlowUserError(
    'flow.error.facebookStoriesSignIn',
    { url: ref.url },
    `Facebook stories need a Facebook sign-in (Settings › Connectors › Facebook): ${ref.url}`,
  );
  const signedIn = await getSiteAccountStatus('facebook').catch(() => false);
  if (!signedIn) throw signInFirst();
  const { status, text, finalUrl } = await page(facebookStoryLink(story.bucket, story.card), true, signal);
  if (status >= 400) return { status, value: null };
  if (isSignInWall(finalUrl, text)) throw signInFirst();
  const bucket = readStoryBucket(readFacebookPage(text), story);
  if (!bucket || bucket.items.length === 0) {
    throw new FlowUserError('flow.error.facebookNoStories', { url: ref.url }, `No Facebook stories up now at ${ref.url}`);
  }
  const focal = storyBucketPost(bucket, story);
  if (!focal) {
    throw new FlowUserError('flow.error.facebookStoryGone', { url: ref.url }, `Facebook story expired or deleted: ${ref.url}`);
  }
  sendLog(`📘 [Facebook] Read ${bucket.items.length} stor${bucket.items.length === 1 ? 'y' : 'ies'} signed in${story.pick ? ` (${story.pick})` : ''}`);
  return { status, value: { focal, replies: [] } };
}

export async function readFacebookThread(url: string, options: ReadOptions = { comments: true }): Promise<XRead<XThread>> {
  const ref = parseFacebookUrl(url);
  if (!ref) return { status: 400, value: null };
  const allowed = options.signedIn !== false;
  if (ref.story) return readStories(ref, ref.story, options.signal, allowed);
  const signedIn = allowed && await getSiteAccountStatus('facebook').catch(() => false);
  let signInEnded = false;
  let signedInEmpty = false;
  if (signedIn) {
    try {
      const read = await readWith(ref, true, options);
      if (read.value) {
        sendLog(`📘 [Facebook] Read signed in — ${read.value.focal.media.length} media, ${read.value.replies.length} comment(s)`);
        return read;
      }
      signInEnded = read.wall;
      signedInEmpty = read.status < 400 && !read.wall;
      sendLog(`📘 [Facebook] The signed-in page held no post (HTTP ${read.status}${read.wall ? ', sign-in wall' : ''}) — reading the public page instead`);
    } catch (err) {
      if (err instanceof FlowUserError || options.signal?.aborted) throw err;
      sendLog(`📘 [Facebook] Signed-in read failed: ${err instanceof Error ? err.message : String(err)} — reading the public page instead`);
    }
  }
  const read = await readWith(ref, false, options);
  if (!read.value && read.status < 400 && (!signedIn || signInEnded)) throw signInRequired(ref.url, allowed);
  if (!read.value && (read.wall || read.unavailable) && signedInEmpty) throw noAccess(ref.url);
  if (read.value) sendLog(`📘 [Facebook] Read — ${read.value.focal.media.length} media, ${read.value.replies.length} comment(s)`);
  return { status: read.status, value: read.value };
}
