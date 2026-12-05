import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { getSiteAccountStatus, siteSession } from '../../siteAccounts';
import { userAgentForUrl } from '../../userAgent';
import {
  instagramHighlightLink, instagramMediaId, instagramStoriesLink, isInstagramHost, parseInstagramUrl, type InstagramRef,
} from '../../../shared/instagramLinks';
import { FlowUserError } from '../userError';
import {
  findPostIn, readComments, readInfoItem, readInstagramPage, readStoryPage, sentToProfile, storyReelPost, type StoryReelWant,
} from './instagramPosts';
import { readSignedInPage, readSignedInProfile, readSignedInStories } from '../../instagram/signedInPage';
import { readInstagramProfile, type ProfileIo } from './instagramProfile';
import { arr, obj, str } from './jsonPick';
import { notForOthersError, signedInOnlyError } from './readAccess';
import { NAVIGATION_HEADERS, resolveShortLink, stayOnHosts } from './siteFetch';
import { siteLabel } from '../../../shared/linkSites/rows';
import type { XPost, XThread } from './xPosts';
import type { XRead } from './xReader';

const API_ORIGIN = 'https://www.instagram.com';
const API_HEADERS = {
  Accept: '*/*',
  'X-IG-App-ID': '936619743392459',
  'X-Requested-With': 'XMLHttpRequest',
  'Sec-Fetch-Site': 'same-origin',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Dest': 'empty',
} as const;

const API_BASE = 'https://www.instagram.com/api/v1/';

const MAX_COMMENT_PAGES = 3;
const MAX_COMMENTS = 40;

const stayOnInstagram = stayOnHosts('Instagram', isInstagramHost);

interface ApiAnswer {
  status: number;
  body: unknown;
}

async function api(path: string, signal: AbortSignal | undefined): Promise<ApiAnswer> {
  const url = `${API_BASE}${path}`;
  const { status, text } = await fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), ...API_HEADERS },
    validateRedirectHost: stayOnInstagram,
    cookiesFrom: siteSession('instagram'),
    origin: API_ORIGIN,
    signal,
  });
  try {
    return { status, body: JSON.parse(text) as unknown };
  } catch {
    return { status, body: null };
  }
}

async function page(url: string, signedIn: boolean, signal: AbortSignal | undefined): Promise<{ status: number; text: string }> {
  return fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), ...NAVIGATION_HEADERS },
    validateRedirectHost: stayOnInstagram,
    ...(signedIn ? { cookiesFrom: siteSession('instagram') } : {}),
    signal,
  });
}

async function readSignedInComments(
  mediaId: string,
  postLink: string,
  signal: AbortSignal | undefined,
  pages = MAX_COMMENT_PAGES,
): Promise<XPost[]> {
  const out: XPost[] = [];
  let cursor = '';
  for (let pageIndex = 0; pageIndex < pages && out.length < MAX_COMMENTS; pageIndex++) {
    const query = `can_support_threading=true&permalink_enabled=false${cursor ? `&min_id=${encodeURIComponent(cursor)}` : ''}`;
    const { body } = await api(`media/${mediaId}/comments/?${query}`, signal);
    const answer = obj(body);
    if (!answer) break;
    out.push(...readComments(arr(answer.comments), postLink));
    cursor = str(answer.next_min_id);
    if (!cursor) break;
  }
  return out.slice(0, MAX_COMMENTS);
}

async function readSignedInPost(
  ref: InstagramRef,
  signal: AbortSignal | undefined,
  comments: boolean,
  forOthers: boolean,
): Promise<XRead<XThread>> {
  const mediaId = instagramMediaId(ref.id);
  const opened = await readSignedInPage(ref.url, (answers) => findPostIn(answers, ref.id) !== null, signal);
  const focal = findPostIn(opened.answers, ref.id);
  if (!focal) {
    const named = opened.html.split(ref.id).length - 1;
    sendLog(`📷 [Instagram] The post page held no post (its HTML names the code ${named}×, ${opened.answers.length} JSON block(s)) — it asked ${opened.operations.join(', ') || 'nothing'}`);
    return { status: opened.status, value: null };
  }
  if (!comments || (forOthers && focal.audience === 'restricted')) return { status: opened.status, value: { focal, replies: [] } };
  const replies = await readSignedInComments(mediaId, focal.link, signal).catch((err: unknown) => {
    signal?.throwIfAborted();
    sendLog(`📷 [Instagram] Comments unreadable signed in: ${err instanceof Error ? err.message : String(err)}`);
    return [];
  });
  return { status: opened.status, value: { focal, replies } };
}

async function readPublicPost(ref: InstagramRef, signal: AbortSignal | undefined): Promise<XRead<XThread>> {
  const { status, text } = await page(ref.url, false, signal);
  return { status, value: status < 400 ? readInstagramPage(text) : null };
}

function signInRequired(url: string, what: 'post' | 'profile' | 'stories', allowed: boolean): FlowUserError {
  if (!allowed) return what === 'post' ? signedInOnlyError('instagram', url) : notForOthersError('instagram', url);
  return new FlowUserError(
    'flow.error.instagramSignIn',
    { url },
    `Instagram ${what} needs an Instagram sign-in (Settings › Connectors › Instagram): ${url}`,
  );
}

interface PostRead {
  signedIn: boolean;
  allowed: boolean;
  comments: boolean;
  forOthers: boolean;
  signal: AbortSignal | undefined;
}

async function readPost(ref: InstagramRef, { signedIn, allowed, comments, forOthers, signal }: PostRead): Promise<XRead<XThread>> {
  if (signedIn) {
    try {
      const read = await readSignedInPost(ref, signal, comments, forOthers);
      if (read.value) {
        sendLog(`📷 [Instagram] Read signed in — ${ref.id} (${read.value.replies.length} comment(s))`);
        return read;
      }
      sendLog(`📷 [Instagram] The signed-in page held no post (HTTP ${read.status}) — reading the public page instead`);
    } catch (err) {
      signal?.throwIfAborted();
      sendLog(`📷 [Instagram] Signed-in read failed: ${err instanceof Error ? err.message : String(err)} — reading the public page instead`);
    }
  }
  const read = await readPublicPost(ref, signal);
  if (!read.value && read.status < 400 && !signedIn) throw signInRequired(ref.url, 'post', allowed);
  return read;
}

function storyGone(url: string): FlowUserError {
  return new FlowUserError('flow.error.instagramStoryGone', { url }, `Instagram story expired, deleted or private: ${url}`);
}

async function readStoryItem(ref: InstagramRef, signal: AbortSignal | undefined): Promise<XThread> {
  const { status, body } = await api(`media/${ref.id}/info/`, signal);
  const focal = readInfoItem(body);
  if (!focal) {
    sendLog(`📷 [Instagram] media/${ref.id}/info/ held no story (HTTP ${status}${str(obj(body)?.message) ? `: ${str(obj(body)?.message)}` : ''})`);
    throw storyGone(ref.url);
  }
  return { focal, replies: [] };
}

function storyPage(ref: InstagramRef): { url: string; want: StoryReelWant } {
  if (ref.kind === 'highlight') return { url: instagramHighlightLink(ref.id), want: { key: `highlight:${ref.id}` } };
  return { url: instagramStoriesLink(ref.author), want: { author: ref.author } };
}

async function readReel(ref: InstagramRef, signal: AbortSignal | undefined): Promise<XThread> {
  const { url, want } = storyPage(ref);
  const opened = await readSignedInStories(url, signal);
  if (opened.status === 404 && ref.kind !== 'highlight') {
    throw new FlowUserError('flow.error.instagramNoAccount', { account: `@${ref.author}` }, `Instagram account not found: @${ref.author} (HTTP 404)`);
  }
  const { answered, reel } = readStoryPage(opened.answers, want);
  const leftStories = sentToProfile(opened.landed);
  if (!reel && !answered && !leftStories) {
    sendLog(`📷 [Instagram] The stories page held no reels (HTTP ${opened.status}, ${opened.answers.length} JSON block(s)) — it asked ${opened.operations.join(', ') || 'nothing'}`);
    throw new FlowUserError('flow.error.xPageUnreadable', { url: ref.url }, `Instagram stories: the stories page held no reels (HTTP ${opened.status}; the site may have changed it): ${ref.url}`);
  }
  if (!reel) {
    if (ref.kind === 'stories') {
      throw new FlowUserError('flow.error.instagramNoStories', { account: `@${ref.author}` }, `@${ref.author} has no stories up now`);
    }
    throw storyGone(ref.url);
  }
  if (reel.items.length === 0) {
    throw new FlowUserError('flow.error.instagramNoStories', { account: `@${reel.author}` }, `@${reel.author} has no stories up now`);
  }
  const focal = storyReelPost(reel, ref);
  if (!focal) throw storyGone(ref.url);
  return { focal, replies: [] };
}

const PROFILE_PAUSE_MS = [1_500, 3_000] as const;

function pause(signal: AbortSignal | undefined): Promise<void> {
  const ms = PROFILE_PAUSE_MS[0] + Math.random() * (PROFILE_PAUSE_MS[1] - PROFILE_PAUSE_MS[0]);
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, ms);
    const stop = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener('abort', stop, { once: true });
  });
}

function profileIo(signal: AbortSignal | undefined): ProfileIo {
  return {
    profile: (author) => readSignedInProfile(author, signal),
    stories: (author) => readSignedInStories(instagramStoriesLink(author), signal),
    comments: (mediaId, postLink) => readSignedInComments(mediaId, postLink, signal, 1),
    pause: () => pause(signal),
  };
}

function isAnswered(err: unknown): boolean {
  return err instanceof FlowUserError && (err.key === 'flow.error.instagramStoryGone' || err.key === 'flow.error.instagramNoStories');
}

async function readStories(ref: InstagramRef, signal: AbortSignal | undefined): Promise<XThread> {
  if (ref.kind !== 'story') return readReel(ref, signal);
  try {
    return await readReel(ref, signal);
  } catch (err) {
    signal?.throwIfAborted();
    if (isAnswered(err)) throw err;
    sendLog(`📷 [Instagram] The account's stories unreadable (${err instanceof Error ? err.message : String(err)}) — reading the linked story alone`);
    return readStoryItem(ref, signal);
  }
}

export async function resolveInstagramShare(ref: InstagramRef, signal: AbortSignal | undefined): Promise<InstagramRef> {
  if (ref.kind !== 'share') return ref;
  let location: string | null;
  try {
    location = await resolveShortLink(ref.url, signal);
  } catch (err) {
    signal?.throwIfAborted();
    throw new FlowUserError('flow.error.xPageUnreadable', { url: ref.url }, `Instagram share link did not resolve: ${err instanceof Error ? err.message : String(err)}`);
  }
  const landed = location ? new URL(location, ref.url) : null;
  const target = landed && isInstagramHost(landed.hostname) ? parseInstagramUrl(landed.toString()) : null;
  if (target?.kind === 'post') {
    sendLog(`📷 [Instagram] Share link ${ref.id} leads to ${target.id}`);
    return target;
  }
  if (!landed || (isInstagramHost(landed.hostname) && /^\/?$/.test(landed.pathname))) {
    throw new FlowUserError('flow.error.shortLinkExpired', { site: siteLabel('instagram') }, `Instagram share link expired or unknown: ${ref.url}`);
  }
  throw new FlowUserError('flow.error.xPostUrl', { url: landed.toString() }, `Instagram share link led to a page that is not a post: ${landed.toString()}`);
}

export async function readInstagramThread(
  url: string,
  signal?: AbortSignal,
  comments = true,
  allowed = true,
  forOthers = false,
): Promise<XRead<XThread>> {
  const parsed = parseInstagramUrl(url);
  if (!parsed) return { status: 400, value: null };
  const ref = await resolveInstagramShare(parsed, signal);
  const signedIn = allowed && await getSiteAccountStatus('instagram').catch(() => false);
  if (ref.kind === 'post') return readPost(ref, { signedIn, allowed, comments, forOthers, signal });
  if (ref.kind === 'profile') {
    if (!signedIn) throw signInRequired(ref.url, 'profile', allowed);
    return { status: 200, value: await readInstagramProfile(ref, profileIo(signal), comments) };
  }
  if (!signedIn) throw signInRequired(ref.url, 'stories', allowed);
  const thread = await readStories(ref, signal);
  sendLog(`📷 [Instagram] Read ${ref.kind} — ${thread.focal.media.length} item(s)`);
  return { status: 200, value: thread };
}
