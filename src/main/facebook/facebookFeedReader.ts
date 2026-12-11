import { sendLog } from '../helpers';
import { Semaphore } from '../flow/lanes';
import { getSiteAccountStatus } from '../siteAccounts';
import { FlowUserError } from '../flow/userError';
import { captureSignedInPage } from '../metaSignedInPage';
import { feedPostCount, readFeedPosts, type FacebookFeedPost } from '../flow/skills/facebookFeed';
import {
  FRIENDS_URL, friendCount, readFacebookFriends, readFacebookProfile, type FacebookFriends, type FacebookProfile,
} from '../flow/skills/facebookProfile';

const DATA_URL = /^https:\/\/www\.facebook\.com\/api\/graphql\/?(?:\?|$)/;
const PAGE_JSON = { sjsOnly: true, marker: ['"post_id"', '"profile_header_renderer"', '"profile_tile_items"'] } as const;
const FRIENDS_JSON = { sjsOnly: true, marker: '"all_friends"' } as const;
const LOAD_TIMEOUT_MS = 90_000;

export const FEED_MAX = 30;
export const FRIENDS_MAX = 500;

export interface FacebookList {
  posts: FacebookFeedPost[];
  profile: FacebookProfile | null;
}

const gate = new Semaphore(1);

function isSignInWall(landed: string | undefined): boolean {
  if (!landed) return false;
  try {
    return /^\/(?:login|checkpoint)(?:[/.]|$)|^\/login\.php/.test(new URL(landed).pathname);
  } catch {
    return false;
  }
}

function signInFirst(): FlowUserError {
  return new FlowUserError(
    'flow.error.facebookListSignIn',
    {},
    'Facebook search, timelines and group feeds need a Facebook sign-in (Settings › Connectors › Facebook).',
  );
}

export async function readFacebookList(url: string, max: number, signal?: AbortSignal): Promise<FacebookList> {
  if (!await getSiteAccountStatus('facebook').catch(() => false)) throw signInFirst();
  const target = Math.max(1, Math.min(max, FEED_MAX));
  const page = await gate.runExclusive(() => captureSignedInPage({
    site: 'facebook',
    label: 'Facebook',
    url,
    dataUrl: DATA_URL,
    pageJson: PAGE_JSON,
    ready: (answers) => feedPostCount(answers) > 0,
    loadTimeoutMs: LOAD_TIMEOUT_MS,
    scroll: { progress: feedPostCount, target, maxScrolls: Math.ceil(target / 3) + 3 },
    signal,
  }), signal);
  if (isSignInWall(page.landed)) throw signInFirst();
  const posts = readFeedPosts(page.answers);
  const profile = readFacebookProfile(page.answers);
  sendLog(`📘 [Facebook] List read signed in — ${posts.length} post(s)${profile ? `, the ${profile.kind}'s header` : ''} (HTTP ${page.status}); page called: ${page.operations.slice(0, 30).join(', ')}`);
  if (posts.length === 0 && page.status >= 400) {
    throw new FlowUserError('flow.error.facebookListUnreadable', { url }, `Facebook answered HTTP ${page.status} for ${url}`);
  }
  return { posts: posts.slice(0, target), profile };
}

export async function readFacebookFriendsList(max: number, signal?: AbortSignal): Promise<FacebookFriends> {
  if (!await getSiteAccountStatus('facebook').catch(() => false)) throw signInFirst();
  const target = Math.max(0, Math.min(max, FRIENDS_MAX));
  const page = await gate.runExclusive(() => captureSignedInPage({
    site: 'facebook',
    label: 'Facebook',
    url: FRIENDS_URL,
    dataUrl: DATA_URL,
    pageJson: FRIENDS_JSON,
    ready: (answers) => readFacebookFriends(answers).count > 0,
    loadTimeoutMs: LOAD_TIMEOUT_MS,
    ...(target > 0 ? { scroll: { progress: friendCount, target, maxScrolls: Math.ceil(target / 30) + 2, panes: true } } : {}),
    signal,
  }), signal);
  if (isSignInWall(page.landed)) throw signInFirst();
  const read = readFacebookFriends(page.answers);
  sendLog(`📘 [Facebook] Friends list read signed in — ${read.count} friend(s), ${read.friends.length} listed (HTTP ${page.status}); page called: ${page.operations.slice(0, 30).join(', ')}`);
  if (read.count === 0 && read.friends.length === 0 && page.status >= 400) {
    throw new FlowUserError('flow.error.facebookListUnreadable', { url: FRIENDS_URL }, `Facebook answered HTTP ${page.status} for ${FRIENDS_URL}`);
  }
  return { ...read, friends: read.friends.slice(0, target) };
}
