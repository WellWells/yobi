import { load } from 'cheerio';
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
  readRelayQuery, readReplyPage, REPLIES_QUERY, repliesRequestBody, unknownProviders,
  type CommentThread, type CommentsQuery, type PageTokens,
} from './facebookComments';
import {
  photoPostId, postPhotoIds, readFacebookPage, readPhotoLinkPage, readPhotoPage, readPostPage, readVideoPage, type FacebookRead,
} from './facebookPosts';
import { feedbackCounts } from './facebookFeed';
import { readStoryBucket, storyBucketPost } from './facebookStories';
import type { Json } from './jsonPick';
import { notForOthersError, signedInOnlyError } from './readAccess';
import { NAVIGATION_HEADERS, stayOnHosts } from './siteFetch';
import type { XPost, XThread } from './xPosts';
import type { XRead } from './xReader';

const ORIGIN = 'https://www.facebook.com';
const GRAPHQL_URL = `${ORIGIN}/api/graphql/`;

const MAX_COMMENTS = 40;
export const COMMENTS_CAP = 300;
const UNPAUSED_COMMENT_PAGES = 4;
const MAX_PHOTO_PAGES = 10;
const MAX_BUNDLES = 40;

const QUERY_MISS_RETRY_MS = 10 * 60_000;

let commentsQuery: CommentsQuery | null = null;
let repliesQuery: CommentsQuery | null = null;
const REPLIES_SEARCH_AFTER = 6;
let queryMissUntil = 0;
let fallbackMissUntil = 0;

export function resetFacebookCommentsQuery(): void {
  commentsQuery = null;
  repliesQuery = null;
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

async function queryInBundles(html: string, signal: AbortSignal | undefined, deadline: number): Promise<CommentsQuery | null> {
  let query: CommentsQuery | null = null;
  let after = 0;
  for (const url of readBundleUrls(html).slice(0, MAX_BUNDLES)) {
    if (query && (repliesQuery || after++ >= REPLIES_SEARCH_AFTER)) break;
    if (Date.now() >= deadline) break;
    try {
      const { status, text } = await fetchRawResponse(url, { headers: { 'User-Agent': userAgentForUrl(url) }, signal });
      if (status >= 400) continue;
      query ??= readCommentsQuery(text);
      repliesQuery ??= readRelayQuery(text, REPLIES_QUERY);
    } catch {
      signal?.throwIfAborted();
    }
  }
  return query;
}

async function findCommentsQuery(html: string, fallbackUrl: string, signal: AbortSignal | undefined, deadline: number): Promise<CommentsQuery | null> {
  if (commentsQuery) return commentsQuery;
  let query: CommentsQuery | null = null;
  let ownMissed = false;
  if (Date.now() >= queryMissUntil) {
    query = await queryInBundles(html, signal, deadline);
    ownMissed = !query;
  }
  if (!query && fallbackUrl && Date.now() >= fallbackMissUntil && Date.now() < deadline) {
    const fallback = await page(fallbackUrl, false, signal).catch(() => {
      signal?.throwIfAborted();
      return null;
    });
    if (fallback && fallback.status < 400) query = await queryInBundles(fallback.text, signal, deadline);
    if (!query && Date.now() < deadline) fallbackMissUntil = Date.now() + QUERY_MISS_RETRY_MS;
  }
  if (ownMissed && !query && Date.now() < deadline) queryMissUntil = Date.now() + QUERY_MISS_RETRY_MS;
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

async function postQuery(name: string, body: string, lsd: string, signedIn: boolean, signal: AbortSignal | undefined): Promise<string | null> {
  try {
    const { text } = await fetchRawResponse(GRAPHQL_URL, {
      headers: {
        'User-Agent': userAgentForUrl(GRAPHQL_URL),
        Accept: '*/*',
        'X-FB-LSD': lsd,
        'X-FB-Friendly-Name': name,
        'Sec-Fetch-Site': 'same-origin',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Dest': 'empty',
      },
      origin: ORIGIN,
      validateRedirectHost: stayOnFacebook,
      post: { contentType: 'application/x-www-form-urlencoded', body },
      ...(signedIn ? { cookiesFrom: siteSession('facebook') } : {}),
      signal,
    });
    return text;
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`📘 [Facebook] ${name} unreadable: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

async function pauseAfter(requests: number, signal: AbortSignal | undefined): Promise<void> {
  if (requests < UNPAUSED_COMMENT_PAGES) return;
  await new Promise((resolve) => setTimeout(resolve, 400 + Math.floor(Math.random() * 600)));
  signal?.throwIfAborted();
}

interface ReplyRead {
  tokens: PageTokens;
  user: string;
  signedIn: boolean;
  postLink: string;
  signal: AbortSignal | undefined;
  deadline: number;
}

async function withReplies(comments: XPost[], threads: CommentThread[], room: number, read: ReplyRead, requestsSoFar: number): Promise<XPost[]> {
  const query = repliesQuery;
  if (!query || room <= 0 || threads.length === 0) return comments;
  const byComment = new Map<string, XPost[]>();
  const seen = new Set(comments.map((c) => c.id));
  let requests = requestsSoFar;
  let left = room;
  for (const thread of threads) {
    let cursor = '';
    const replies: XPost[] = [];
    for (let pageIndex = 0; left > 0 && Date.now() < read.deadline && pageIndex < Math.ceil(thread.replyCount / 5) + 1; pageIndex++) {
      await pauseAfter(requests++, read.signal);
      const text = await postQuery(REPLIES_QUERY, repliesRequestBody({ query, thread, cursor, tokens: read.tokens, user: read.user }), read.tokens.lsd, read.signedIn, read.signal);
      const answer = text === null ? null : readReplyPage(text, read.postLink, thread.commentId);
      if (!answer) {
        if (text !== null && isQueryError(text)) {
          repliesQuery = null;
          sendLog(`📘 [Facebook] The replies query was refused: ${text.slice(0, 200)}`);
          return interleave(comments, byComment);
        }
        break;
      }
      const fresh = answer.comments.filter((c) => !seen.has(c.id)).slice(0, left);
      for (const c of fresh) seen.add(c.id);
      replies.push(...fresh);
      left -= fresh.length;
      cursor = answer.cursor;
      if (!cursor || fresh.length === 0) break;
    }
    if (replies.length) byComment.set(thread.commentId, replies);
    if (left <= 0 || Date.now() >= read.deadline) break;
  }
  return interleave(comments, byComment);
}

function interleave(comments: XPost[], byComment: ReadonlyMap<string, XPost[]>): XPost[] {
  return comments.flatMap((c) => [c, ...(byComment.get(c.id) ?? [])]);
}

async function readComments(source: CommentsSource, signedIn: boolean, max: number, replies: boolean, signal: AbortSignal | undefined, deadline: number): Promise<XPost[]> {
  const { html, feedbackId, postLink } = source;
  const maxPages = Math.ceil(max / 5) + 2;
  const tokens = readPageTokens(html);
  if (!feedbackId || !tokens.lsd) return [];
  const query = await findCommentsQuery(html, source.fallbackUrl, signal, deadline);
  if (!query) {
    sendLog('📘 [Facebook] The comments query was not in the page\'s bundles — reading the post without comments');
    return [];
  }
  const user = signedIn ? await signedInUser() : '0';
  const out: XPost[] = [];
  const threads: CommentThread[] = [];
  const seen = new Set<string>();
  let cursor = '';
  let order = ALL_COMMENTS;
  let requests = 0;
  for (let pageIndex = 0; pageIndex < maxPages && out.length < max && Date.now() < deadline; pageIndex++) {
    await pauseAfter(requests++, signal);
    const text = await postQuery(COMMENTS_QUERY, commentsRequestBody({ query, feedbackId, cursor, tokens, user, order }), tokens.lsd, signedIn, signal);
    if (text === null) break;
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
    threads.push(...answer.threads.filter((t) => fresh.some((c) => c.id === t.commentId)));
    cursor = answer.cursor;
    if (!cursor || (fresh.length === 0 && answer.comments.length > 0)) break;
  }
  const comments = out.slice(0, max);
  if (!replies) return comments;
  if (!repliesQuery && threads.length) sendLog('📘 [Facebook] The replies query was not in the page\'s bundles — comments read without their replies');
  const kept = threads.filter((t) => comments.some((c) => c.id === t.commentId));
  return withReplies(comments, kept, max - comments.length, { tokens, user, signedIn, postLink, signal, deadline }, requests);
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
  maxComments?: number;
  replies?: boolean;
  deadline?: number;
  signal?: AbortSignal;
  signedIn?: boolean;
}

async function withPostText(read: FacebookRead, postId: string, signedIn: boolean, signal?: AbortSignal): Promise<FacebookRead> {
  const owner = parseFacebookUrl(read.thread.focal.link) ? new URL(read.thread.focal.link).pathname.split('/')[1] : '';
  const post = postId && owner ? parseFacebookUrl(`${ORIGIN}/${owner}/posts/${postId}/`) : null;
  if (!post) return read;
  const until = Date.now() + ASK_AGAIN_WITHIN_MS;
  let words = '';
  let opening = '';
  try {
    for (let ask = 0; ask <= EMPTY_PAGE_RETRIES && Date.now() < until; ask += 1) {
      const { status, text, finalUrl } = await page(post.url, signedIn, signal);
      const found = status < 400 ? readPostPage(readFacebookPage(text), post) : null;
      words = found?.thread.focal.text ?? '';
      if (found || status >= 400 || isSignInWall(finalUrl, text)) break;
      opening ||= openingOf(text, post.id);
    }
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`📘 [Facebook] The photo's post text was unreadable: ${err instanceof Error ? err.message : String(err)}`);
  }
  words ||= opening;
  return words ? { ...read, thread: { ...read.thread, focal: { ...read.thread.focal, text: words } } } : read;
}

function openingOf(html: string, postId: string): string {
  const $ = load(html.slice(0, Math.max(0, html.indexOf('</head>'))));
  const meta = (name: string): string => ($(`meta[property="og:${name}"]`).attr('content') ?? '').trim();
  return meta('url').includes(postId) ? meta('description') : '';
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
  const maxComments = Math.max(1, Math.min(options.maxComments ?? MAX_COMMENTS, COMMENTS_CAP));
  const deadline = options.deadline ?? Infinity;
  const replies = options.comments
    ? await readComments(source, signedIn, maxComments, options.replies === true, signal, deadline).catch((err: unknown) => {
      signal?.throwIfAborted();
      sendLog(`📘 [Facebook] Comments unreadable: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    })
    : [];
  const counts = feedbackCounts(read.feedbackId ? facebookPage.byId.get(read.feedbackId) ?? [] : []);
  return {
    status,
    value: {
      focal: {
        ...focal,
        replyCount: Math.max(focal.replyCount, counts.comments, replies.length),
        likeCount: Math.max(focal.likeCount, counts.reactions),
        shareCount: counts.shares,
        reactionKinds: counts.reactionKinds,
      },
      replies,
      ...(options.comments && replies.length < maxComments && Date.now() >= deadline ? { cut: true as const } : {}),
    },
    wall: false,
  };
}

function signInRequired(url: string, allowed: boolean): FlowUserError {
  if (!allowed) return signedInOnlyError('facebook', url);
  return new FlowUserError(
    'flow.error.facebookSignIn',
    { url },
    `This Facebook post needs a Facebook sign-in (Settings › Connectors › Facebook): ${url}`,
  );
}

const EMPTY_PAGE_RETRIES = 2;
const ASK_AGAIN_WITHIN_MS = 20_000;

async function readPublic(ref: FacebookRef, options: ReadOptions): Promise<PageRead> {
  const until = Math.min(Date.now() + ASK_AGAIN_WITHIN_MS, options.deadline ?? Infinity);
  let read = await readWith(ref, false, options);
  for (let again = 0; again < EMPTY_PAGE_RETRIES; again += 1) {
    if (read.value || read.status >= 400 || read.wall || read.unavailable || Date.now() >= until) break;
    sendLog('📘 [Facebook] The public page came without its post — asking again');
    read = await readWith(ref, false, options);
  }
  return read;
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
  const read = await readPublic(ref, options);
  if (!read.value && read.status < 400 && (!signedIn || signInEnded)) throw signInRequired(ref.url, allowed);
  if (!read.value && (read.wall || read.unavailable) && signedInEmpty) throw noAccess(ref.url);
  if (read.value) sendLog(`📘 [Facebook] Read — ${read.value.focal.media.length} media, ${read.value.replies.length} comment(s)`);
  return { status: read.status, value: read.value };
}
