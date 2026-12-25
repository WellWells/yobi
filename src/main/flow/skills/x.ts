import { sendLog } from '../../helpers';
import { makeCheckpointStore } from '../checkpoint';
import { Semaphore } from '../lanes';
import { openSeenCache, type SeenCheckpoint } from '../seenCache';
import { keptItems, newsOf, withWaiting, type NewsSource } from './listNews';
import { throwIfStopped } from '../stopSignal';
import { FlowUserError } from '../userError';
import { BROWSER_STEP_TIMEOUT_MS } from '../runtime';
import { parseXHandle, splitXAccountLines } from '../../../shared/xHandles';
import { postSiteNames } from '../../../shared/linkSites/rows';
import { parseXMediaInput, photoUrl } from '../../../shared/xMedia';
import { X_POSTS_MAX_PER_RUN } from '../../../shared/flowFeedCaps';
import { sealThreadText } from '../../../shared/builtin/prompts';
import { readLinkedThread, siteName } from './postReader';
import { readAccessOf } from './readAccess';
import { buildPushThreadEnvelope } from './pushThread';
import { OPTIONAL_IMAGES_MAX } from './llmOptionalImages';
import { formatPostTime, readAccountPosts, readTrendPosts, readXTrends, XSignInRequiredError, type XRead } from './xReader';
import type { XPost, XThread, XTrend } from './xPosts';

export { formatPostTime };

const xPostsCheckpoints = makeCheckpointStore<SeenCheckpoint>('x_posts');

const X_FETCH_CONCURRENCY = 2;
const MAX_NEW_PER_RUN = X_POSTS_MAX_PER_RUN;
const DEFAULT_PER_ACCOUNT = 5;
const DEFAULT_MAX_REPLIES = 20;
const TITLE_MAX_CHARS = 80;

const DAY_MS = 86_400_000;

function clip(text: string, maxChars: number): string {
  const chars = Array.from(text);
  return chars.length > maxChars ? `${chars.slice(0, maxChars).join('')}…` : text;
}

function titleOf(post: XPost): string {
  const firstLine = post.text.split('\n').find((line) => line.trim())?.trim() ?? '';
  return firstLine ? clip(firstLine, TITLE_MAX_CHARS) : `@${post.author}`;
}

export function postItem(post: XPost): Record<string, string> {
  return {
    title: titleOf(post),
    link: post.link,
    author: `@${post.author}`,
    name: post.name,
    date: formatPostTime(post.createdAt),
    text: post.text,
    image: post.image,
    replies: String(post.replyCount),
    likes: String(post.likeCount),
  };
}

function describePost(post: XPost, nowMs: number): string {
  const ageH = Math.round((nowMs - post.createdAt) / 3_600_000);
  return `${post.id} (${formatPostTime(post.createdAt)}, ${ageH} h ago)`;
}

function accountKeyOf(handle: string): string {
  return `x:${handle.toLowerCase()}`;
}

interface AccountFetch {
  handle: string;
  posts?: XPost[];
  limited?: boolean;
  logs: string[];
}

async function fetchAccount(handle: string): Promise<AccountFetch> {
  const logs: string[] = [];
  let page: XRead<XPost[]>;
  try {
    page = await readAccountPosts(handle);
  } catch (err) {
    logs.push(`🐦 [Flow] X Posts: @${handle} — failed to load: ${err instanceof Error ? err.message : String(err)}`);
    return { handle, logs };
  }
  if (!page.value) {
    logs.push(page.status === 404
      ? `🐦 [Flow] X Posts: @${handle} — no such account`
      : page.status === 429
        ? `🐦 [Flow] X Posts: @${handle} — X is limiting how often it answers (HTTP 429)`
        : `🐦 [Flow] X Posts: @${handle} — the page carried no posts (HTTP ${page.status}; X may have changed the page)`);
    return { handle, logs, limited: page.status === 429 };
  }
  return { handle, posts: page.value, logs };
}

export async function execXPosts(config: Record<string, string>, stepId: string): Promise<string> {
  const lines = splitXAccountLines(config.accounts ?? '');
  const handles: string[] = [];
  for (const line of lines) {
    const handle = parseXHandle(line);
    if (!handle) {
      sendLog(`🐦 [Flow] X Posts: skipped "${line}" — not an X account`);
      continue;
    }
    if (!handles.some((h) => h.toLowerCase() === handle.toLowerCase())) handles.push(handle);
  }
  if (handles.length === 0) throw new FlowUserError('flow.error.requiredXAccounts', {}, 'X Posts: no X account to read');

  const perAccount = Math.max(1, parseInt(config.perAccount ?? '', 10) || DEFAULT_PER_ACCOUNT);
  sendLog(`🐦 [Flow] X Posts step — ${handles.length} account(s), latest ${perAccount} each`);

  const nowIso = new Date().toISOString();
  const now = Date.parse(nowIso);
  const cache = await openSeenCache(xPostsCheckpoints, stepId);
  const windowDays = Math.round((now - cache.newSince) / DAY_MS);
  const isFresh = (post: XPost): boolean => post.createdAt >= cache.newSince;

  const gate = new Semaphore(X_FETCH_CONCURRENCY);
  const fetched = await Promise.all(handles.map((handle) => gate.runExclusive(() => fetchAccount(handle))));

  throwIfStopped();

  const emitted: XPost[] = [];
  const held: XPost[] = [];
  const allKeys: string[] = [];
  const unread: string[] = [];
  let readable = 0;
  for (const { handle, posts: listed, logs } of fetched) {
    for (const line of logs) sendLog(line);
    if (!listed) {
      unread.push(accountKeyOf(handle));
      continue;
    }
    readable++;
    const source: NewsSource<XPost> = { key: accountKeyOf(handle), limit: perAccount, linkOf: (p) => p.link, timeOf: (p) => p.createdAt };
    const posts = withWaiting(listed, cache, source);
    if (posts.length === 0) {
      sendLog(`🐦 [Flow] X Posts: @${handle} — no posts`);
      unread.push(source.key);
      continue;
    }
    allKeys.push(source.key, ...posts.map((p) => p.link));

    if (!cache.isKnown(source.key) && !cache.lapsed) {
      if (isFresh(posts[0])) {
        sendLog(`🐦 [Flow] X Posts: @${handle} — new account, seeding latest 1: ${describePost(posts[0], now)}`);
        emitted.push(posts[0]);
      } else {
        sendLog(`🐦 [Flow] X Posts: @${handle} — new account, latest post is older than ${windowDays} days — seeding none`);
      }
      continue;
    }
    const fresh = newsOf(posts, cache, source).filter((p) => isFresh(p) || cache.isWaiting(p.link));
    sendLog(`🐦 [Flow] X Posts: @${handle} — ${fresh.length} new post(s)`);
    for (const p of fresh) sendLog(`🐦 [Flow] X Posts: @${handle} — new: ${describePost(p, now)}`);
    emitted.push(...fresh.slice(0, perAccount));
    held.push(...fresh.slice(perAccount));
  }

  if (readable === 0) {
    if (fetched.every(({ limited }) => limited)) throw new FlowUserError('flow.error.siteThrottled', { site: 'X' }, 'X Posts: X is limiting how often it answers (HTTP 429)');
    throw new FlowUserError('flow.error.xUnreadable', {}, 'X Posts: none of the listed accounts could be read');
  }
  let out = [...emitted].sort((a, b) => b.createdAt - a.createdAt);
  if (out.length > MAX_NEW_PER_RUN) {
    sendLog(`🐦 [Flow] X Posts: capping to the latest ${MAX_NEW_PER_RUN} new post(s)`);
    held.push(...out.slice(MAX_NEW_PER_RUN));
    out = out.slice(0, MAX_NEW_PER_RUN);
  }
  const waits = held.sort((a, b) => b.createdAt - a.createdAt);
  for (const p of waits) sendLog(`🐦 [Flow] X Posts: held for the next run by the cap: ${describePost(p, now)}`);
  if (allKeys.length > 0) {
    await cache.commit({
      observed: allKeys, handed: out.map((p) => p.link), deferred: waits.map((p) => p.link), unread,
      keep: keptItems([...out, ...waits], (p) => accountKeyOf(p.author), (p) => p.link),
    });
  }

  if (out.length === 0) {
    sendLog('🐦 [Flow] X Posts: no new posts since last run');
    return '[]';
  }
  sendLog(`🐦 [Flow] X Posts: returning ${out.length} post(s)`);
  return JSON.stringify(out.map(postItem));
}

function handleOf(post: XPost): string {
  return post.author ? `@${post.author}` : '';
}

function byline(post: XPost): string {
  const handle = handleOf(post);
  const who = handle ? `**${handle}**${post.name ? ` (${post.name})` : ''}` : post.name ? `**${post.name}**` : '';
  return [who, formatPostTime(post.createdAt)].filter(Boolean).join(' · ');
}

function ownOpening(post: XPost): string {
  return post.heading?.trim() && !post.card ? post.heading : '';
}

export function unshownMediaLine(post: Pick<XPost, 'media'>): string {
  const count = (kind: XPost['media'][number]['kind']) => post.media.filter((item) => item.kind === kind).length;
  const videos = count('video');
  const gifs = count('gif');
  const parts = [
    videos > 0 ? `${videos} video${videos > 1 ? 's' : ''}` : '',
    gifs > 0 ? `${gifs} GIF${gifs > 1 ? 's' : ''}` : '',
  ].filter(Boolean);
  return parts.length > 0 ? `MEDIA: ${parts.join(', ')} (not attached)` : '';
}

function accessLine(post: Pick<XPost, 'preview'>): string {
  return post.preview ? 'ACCESS: paid post; the site shows a visitor only part of it (its opening or summary), not the whole text' : '';
}

function postBlock(post: XPost): string {
  return [ownOpening(post) || byline(post), post.text, unshownMediaLine(post), accessLine(post), post.link].filter(Boolean).join('\n');
}

function replyBlock(post: XPost): string {
  return [byline(post), post.text].filter(Boolean).join('\n');
}

function postRecord(post: XPost): Record<string, string> {
  return {
    author: handleOf(post),
    name: post.name,
    date: formatPostTime(post.createdAt),
    text: post.text,
    link: post.link,
    likes: String(post.likeCount),
  };
}

export function analysisPhotoUrls(post: Pick<XPost, 'media' | 'quoteMedia'>): string {
  const photosOf = (media: XPost['media']) => media.filter((item) => item.kind === 'photo' && item.image);
  const own = photosOf(post.media);
  const photos = own.length > 0 ? own : photosOf(post.quoteMedia);
  return photos
    .slice(0, OPTIONAL_IMAGES_MAX)
    .map((item) => photoUrl(item, 'medium'))
    .filter((url) => url.startsWith('https://'))
    .join('\n');
}

export function buildXThreadEnvelope(focal: XPost, replies: XPost[], platform = 'X', account?: XThread['account']): string {
  const replyText = replies.map(replyBlock).join('\n\n---\n\n');
  return JSON.stringify({
    output: sealThreadText(account ? account.text : [postBlock(focal), replyText].filter(Boolean).join('\n\n---\n\n')),
    subject: account ? 'account' : 'post',
    ...(account ? { posts: String(account.posts) } : {}),
    photos: account ? '' : analysisPhotoUrls(focal),
    platform,
    ...(ownOpening(focal) ? { opening: ownOpening(focal) } : {}),
    ...(focal.preview ? { preview: '1' } : {}),
    text: focal.text,
    author: handleOf(focal),
    name: focal.name,
    date: formatPostTime(focal.createdAt),
    link: focal.link,
    image: focal.image,
    replyCount: String(focal.replyCount),
    shown: String(replies.length),
    replies: JSON.stringify(replies.map(postRecord)),
    replyText,
  });
}

export async function execXThread(config: Record<string, string>, signal?: AbortSignal): Promise<string> {
  const url = (config.url ?? '').trim().split(/\s+/)[0] ?? '';
  const link = parseXMediaInput(url);
  if (!link) {
    throw new FlowUserError('flow.error.xPostUrl', { url }, `X Thread: not a post link of a site it reads (${postSiteNames()}): ${url}`);
  }
  const parsedMax = parseInt(config.maxReplies ?? '', 10);
  const maxReplies = Number.isFinite(parsedMax) && parsedMax >= 0 ? parsedMax : DEFAULT_MAX_REPLIES;

  const site = siteName(link.source);
  sendLog(`🐦 [Flow] ${site} Thread step — ${link.id}`);
  const thread = await readLinkedThread(link, 'Thread', signal, readAccessOf(config));
  if (thread.pushes) {
    sendLog(`🐦 [Flow] ${site} Thread: ${thread.pushes.lines.length} push(es) read`);
    return buildPushThreadEnvelope(thread.focal, thread.pushes, maxReplies, site);
  }
  const replies = thread.replies.slice(0, maxReplies);
  sendLog(`🐦 [Flow] ${site} Thread: @${thread.focal.author} — ${replies.length} of ${thread.focal.replyCount} repl(ies) readable`);
  return buildXThreadEnvelope(thread.focal, replies, site, thread.account);
}

const DEFAULT_MAX_TRENDS = 20;
const DEFAULT_POSTS_PER_TREND = 5;
const MAX_POSTS_PER_TREND = 20;
const TREND_POST_MAX_CHARS = 500;
const TREND_SEARCH_RESERVE_MS = 60_000;

async function readPostsPerTrend(trends: XTrend[], perTrend: number, deadline: number): Promise<XPost[][]> {
  const out: XPost[][] = trends.map(() => []);
  let read = 0;
  for (const [index, trend] of trends.entries()) {
    if (Date.now() > deadline) {
      sendLog(`🐦 [Flow] X Trends: out of time — ${trends.length - index} trend(s) left without posts`);
      break;
    }
    try {
      out[index] = (await readTrendPosts(trend)).slice(0, perTrend);
      read++;
      sendLog(`🐦 [Flow] X Trends: "${trend.name}" — ${out[index].length} top post(s)`);
    } catch (err) {
      sendLog(`🐦 [Flow] X Trends: "${trend.name}" — posts unreadable: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (read === 0 && trends.length > 0) sendLog('🐦 [Flow] X Trends: no trend\'s posts could be read — returning the names only');
  return out;
}

export async function execXTrends(config: Record<string, string>): Promise<string> {
  const started = Date.now();
  const parsedMax = parseInt(config.maxItems ?? '', 10);
  const maxItems = Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : DEFAULT_MAX_TRENDS;
  const parsedPosts = parseInt(config.postsPerTrend ?? '', 10);
  const perTrend = Math.min(MAX_POSTS_PER_TREND, Number.isFinite(parsedPosts) && parsedPosts >= 0 ? parsedPosts : DEFAULT_POSTS_PER_TREND);
  sendLog(`🐦 [Flow] X Trends step — up to ${maxItems} trend(s), ${perTrend} top post(s) each`);
  let trends;
  try {
    trends = await readXTrends();
  } catch (err) {
    if (err instanceof XSignInRequiredError) {
      throw new FlowUserError('flow.error.xSignInRequired', {}, `X Trends: ${err.message}`);
    }
    throw err;
  }
  const picked = trends.slice(0, maxItems);
  const posts = perTrend > 0
    ? await readPostsPerTrend(picked, perTrend, started + BROWSER_STEP_TIMEOUT_MS - TREND_SEARCH_RESERVE_MS)
    : picked.map(() => []);
  return JSON.stringify(picked.map((trend, index) => ({
    title: trend.name,
    link: trend.link,
    context: trend.context,
    volume: trend.volume,
    rank: String(index + 1),
    posts: posts[index].map((post) => ({ ...postRecord(post), text: clip(post.text, TREND_POST_MAX_CHARS) })),
  })));
}
