import { FlowUserError } from '../userError';
import { sendLog } from '../../helpers';
import { ReadCache, readThrough, type CachedRead } from '../../downloader/readCache';
import { getSiteAccountStatus } from '../../siteAccounts';
import type { SiteAccount } from '../../../shared/types';
import { isAccountLink, isStoryLink, type PostSource, type XMediaInput } from '../../../shared/xMedia';
import { rowById } from '../../../shared/linkSites/rows';
import { parseZhihuUrl } from '../../../shared/linkSites/zhihuLinks';
import type { PostRef, PostSiteId } from '../../../shared/linkSites/types';
import { readDcardThread } from './dcardReader';
import { readFacebookThread } from './facebookReader';
import { readInstagramLink } from './instagramYtdlp';
import { readPttThread } from './pttReader';
import { readRedditThread } from './redditReader';
import { readThreadsPostThread } from './threadsReader';
import { readTikTokThread } from './tiktokReader';
import { readTruthSocialThread } from './truthSocialReader';
import { readWeiboThread } from './weiboReader';
import { appStoreNotFound, readAppStoreThread } from './appStoreReader';
import { playNotFound, readPlayThread } from './playReader';
import { readBlueskyThread } from './blueskyReader';
import { readDoubanThread } from './doubanReader';
import { readFourChanThread } from './fourChanReader';
import { readPixnetThread } from './pixnetReader';
import { readVocusThread } from './vocusReader';
import { readMattersThread } from './mattersReader';
import { readUdnBlogThread } from './udnBlogReader';
import { readWalkerLandThread } from './walkerlandReader';
import { readGamerHomeThread } from './gamerHomeReader';
import { readIthelpThread } from './ithelpReader';
import { readHackmdThread } from './hackmdReader';
import { readIfoodieThread } from './ifoodieReader';
import { readUniqloThread, uniqloNotFound } from './uniqloReader';
import { readLinkedInThread } from './linkedInReader';
import { readMastodonThread } from './mastodonReader';
import { readNineGagThread } from './nineGagReader';
import { readOdyseeThread } from './odyseeReader';
import { readOkRuThread } from './okRuReader';
import { readPinterestThread } from './pinterestReader';
import { readPx500Thread } from './px500Reader';
import { readSnapchatThread } from './snapchatReader';
import { readTumblrThread } from './tumblrReader';
import { readZhihuThread } from './zhihuReader';
import { isSignedInOnly, signInForSite, threadForOthers } from './readAccess';
import type { ReadAccess, SignInUse } from './readAccess';
import { readPostThread, type XRead } from './xReader';
import type { XPost, XThread } from './xPosts';

export type PostLink = Pick<PostRef, 'url' | 'id' | 'author'>;

export interface SiteReadOptions {
  comments: boolean;
  signal?: AbortSignal;
  interactive?: boolean;
  signedIn: boolean;
  forOthers?: boolean;
}

export interface SiteReader {
  read(link: PostLink, options: SiteReadOptions): Promise<XRead<XThread>>;
  account?: SiteAccount;
  othersAsVisitor?: true;
  fileStem?(post: XPost): string;
  notFound?(link: PostLink): FlowUserError;
  keepMs?: number;
}

export const SITE_READERS: Record<PostSiteId, SiteReader> = {
  x: { read: (link, { signal, signedIn }) => readPostThread(link, signal, signedIn), account: 'x' },
  threads: {
    read: (link, { signal, signedIn, forOthers }) => readThreadsPostThread(link.url, { signal, signedIn, forOthers }),
    account: 'threads',
  },
  instagram: {
    read: (link, { comments, signal, signedIn, forOthers }) => readInstagramLink(link.url, signal, comments, signedIn, forOthers),
    account: 'instagram',
  },
  facebook: {
    read: (link, { comments, signal, signedIn }) => readFacebookThread(link.url, { comments, signal, signedIn }),
    account: 'facebook',
    othersAsVisitor: true,
    fileStem: (post) => `facebook-${post.id}`,
  },
  tiktok: { read: (link, { comments, signal }) => readTikTokThread(link.url, { comments, signal }) },
  ptt: { read: (link, { signal }) => readPttThread(link.url, signal) },
  dcard: {
    read: (link, { comments, signal, interactive }) => readDcardThread(link.url, { comments, signal, interactive }),
    fileStem: (post) => `dcard-${post.id}`,
  },
  reddit: {
    read: (link, { comments, signal, interactive }) => readRedditThread(link.url, { comments, signal, interactive }),
    fileStem: (post) => `reddit-${post.id}`,
  },
  weibo: {
    read: (link, { comments, signal }) => readWeiboThread(link.url, { comments, signal }),
    fileStem: (post) => `weibo-${post.id}`,
  },
  truthsocial: {
    read: (link, { signal }) => readTruthSocialThread(link.url, { signal }),
  },
  bluesky: { read: readBlueskyThread, fileStem: (post) => `${post.author}-${post.link.split('/').at(-1) ?? post.id}` },
  mastodon: { read: readMastodonThread, fileStem: (post) => `mastodon-${post.id.replace(/[^\w.-]+/g, '-')}` },
  linkedin: { read: readLinkedInThread, fileStem: (post) => `linkedin-${post.id}` },
  pinterest: { read: readPinterestThread, fileStem: (post) => `pinterest-${post.id}` },
  tumblr: { read: readTumblrThread },
  zhihu: { read: readZhihuThread, account: 'zhihu', othersAsVisitor: true, fileStem: zhihuFileStem },
  douban: { read: readDoubanThread, fileStem: (post) => `douban-${post.id}` },
  ninegag: { read: readNineGagThread, fileStem: (post) => `9gag-${post.id}` },
  px500: { read: readPx500Thread, fileStem: (post) => `500px-${post.id}` },
  snapchat: { read: readSnapchatThread, fileStem: (post) => `snapchat-${post.id}` },
  odysee: { read: readOdyseeThread, fileStem: (post) => `odysee-${post.id}` },
  okru: { read: readOkRuThread, fileStem: (post) => `okru-${post.id}` },
  fourchan: { read: readFourChanThread, fileStem: (post) => `4chan-${post.id}` },
  pixnet: { read: readPixnetThread, fileStem: (post) => `pixnet-${post.id}` },
  vocus: { read: readVocusThread, fileStem: (post) => `vocus-${post.id}` },
  matters: { read: readMattersThread, fileStem: (post) => `matters-${post.id}` },
  udnblog: { read: readUdnBlogThread, fileStem: (post) => `udnblog-${post.id}` },
  walkerland: { read: (link, { signal }) => readWalkerLandThread(link, { signal }), fileStem: (post) => `walkerland-${post.id}` },
  gamerhome: { read: readGamerHomeThread, fileStem: (post) => `gamerhome-${post.id}` },
  ithelp: { read: readIthelpThread, fileStem: (post) => `ithelp-${post.id}` },
  hackmd: { read: readHackmdThread, fileStem: (post) => `hackmd-${post.id}`, keepMs: 4 * 60_000 },
  ifoodie: { read: readIfoodieThread, fileStem: (post) => `ifoodie-${post.id}` },
  uniqlo: {
    read: (link, { comments, signal }) => readUniqloThread(link, { comments, signal }),
    fileStem: (post) => `uniqlo-${post.id}`,
    notFound: uniqloNotFound,
  },
  gu: {
    read: (link, { comments, signal }) => readUniqloThread(link, { comments, signal }),
    fileStem: (post) => `gu-${post.id}`,
    notFound: uniqloNotFound,
  },
  appstore: {
    read: (link, { signal }) => readAppStoreThread(link, signal),
    fileStem: (post) => `appstore-${post.id}`,
    notFound: appStoreNotFound,
  },
  googleplay: {
    read: (link, { signal }) => readPlayThread(link, signal),
    fileStem: (post) => `googleplay-${post.id}`,
    notFound: playNotFound,
  },
};

function zhihuFileStem(post: XPost): string {
  return `zhihu-${parseZhihuUrl(post.link)?.kind ?? 'post'}-${post.id}`;
}

export function postFileStem(source: PostSource, post: XPost): string {
  return SITE_READERS[source].fileStem?.(post) ?? `${post.author || source}-${post.id}`;
}

export function siteName(source: PostSource): string {
  return rowById(source)?.label ?? source;
}

export async function readLinkedThread(
  input: XMediaInput,
  step: string,
  signal: AbortSignal | undefined,
  access: Partial<ReadAccess>,
): Promise<XThread> {
  return (await readLinkedThreadCached(input, step, signal, access)).value;
}

export const POST_READ_TTL_MS = 60 * 60_000;
export const THREAD_READ_TTL_MS = 30 * 60_000;
export const MENU_READ_TTL_MS = 5 * 60_000;

const threadReads = new ReadCache<XThread>();

export function readTtl(input: XMediaInput, step: string): number {
  const keep = SITE_READERS[input.source].keepMs ?? Infinity;
  if (isStoryLink(input) || isAccountLink(input)) return Math.min(MENU_READ_TTL_MS, keep);
  return Math.min(step === 'media' ? POST_READ_TTL_MS : THREAD_READ_TTL_MS, keep);
}

function readKey(input: XMediaInput, step: string, signIn: Exclude<SignInUse, 'posts'>): string {
  return [input.source, input.url, step === 'media' ? 'media' : 'thread', signIn].join('|');
}

export async function readLinkedThreadCached(
  input: XMediaInput,
  step: string,
  signal: AbortSignal | undefined,
  access: Partial<ReadAccess>,
): Promise<CachedRead<XThread>> {
  const signIn = signInFor(input, access);
  const read = await readThrough(threadReads, readKey(input, step, signIn), readTtl(input, step), () => readFresh(input, step, signal, access, signIn), { copy: (thread) => structuredClone(thread) });
  if (read.cached) sendLog(`♻️ [${siteName(input.source)}] ${input.id}: read a moment ago — not asking the site again`);
  return read;
}

export function forgetLinkedThread(input: XMediaInput, step: string, access: Partial<ReadAccess>): void {
  threadReads.delete(readKey(input, step, signInFor(input, access)));
}

async function readFresh(
  input: XMediaInput,
  step: string,
  signal: AbortSignal | undefined,
  access: Partial<ReadAccess>,
  signIn: Exclude<SignInUse, 'posts'>,
): Promise<XThread> {
  const reader = SITE_READERS[input.source];
  const options: SiteReadOptions = {
    comments: step !== 'media',
    signal,
    interactive: access?.interactive === true,
    signedIn: signIn === 'full',
  };
  const account = signIn === 'others' ? reader.account : undefined;
  if (!account) return threadOf(input, step, await reader.read(input, options));
  return readForOthers(input, step, account, options);
}

function signInFor(input: XMediaInput, access: Partial<ReadAccess> | undefined): Exclude<SignInUse, 'posts'> {
  const signIn = signInForSite(access, SITE_READERS[input.source].account);
  if (signIn !== 'posts') return signIn;
  return isStoryLink(input) || isAccountLink(input) ? 'others' : 'full';
}

async function readForOthers(input: XMediaInput, step: string, account: SiteAccount, options: SiteReadOptions): Promise<XThread> {
  const reader = SITE_READERS[input.source];
  const site = siteName(input.source);
  const { signal } = options;
  let visitorFailure: unknown;
  try {
    const visitor = await reader.read(input, options);
    if (visitor.value) return visitor.value;
    visitorFailure = missingPost(input, step, visitor.status);
  } catch (err) {
    if (!isSignedInOnly(err)) throw err;
    visitorFailure = err;
  }
  signal?.throwIfAborted();
  if (reader.othersAsVisitor) throw visitorFailure;
  if (!(await getSiteAccountStatus(account).catch(() => false))) throw visitorFailure;
  let thread: XThread | null = null;
  try {
    thread = (await reader.read(input, { ...options, signedIn: true, forOthers: true })).value;
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`🔒 [${site}] Signed-in read for someone else failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!thread) throw visitorFailure;
  const audience = thread.focal.audience ?? 'unknown';
  sendLog(`🔒 [${site}] Read with the sign-in for someone else — the post is marked ${audience}`);
  return threadForOthers(thread, account, input.url);
}

function threadOf(input: XMediaInput, step: string, page: XRead<XThread>): XThread {
  if (page.value) return page.value;
  throw missingPost(input, step, page.status);
}

const REFUSED_STATUSES: ReadonlySet<number> = new Set([403, 418, 429, 999]);

function missingPost(input: XMediaInput, step: string, status: number): FlowUserError {
  const { url } = input;
  const what = `${siteName(input.source)} ${step}`;
  if (status === 404) {
    const notFound = SITE_READERS[input.source].notFound;
    if (notFound) return notFound(input);
    return new FlowUserError('flow.error.xPostMissing', { url }, `${what}: post not found (HTTP 404): ${url}`);
  }
  if (REFUSED_STATUSES.has(status)) {
    return new FlowUserError('flow.error.siteThrottled', { site: siteName(input.source) }, `${what}: the site refused the read (HTTP ${status}): ${url}`);
  }
  return new FlowUserError(
    'flow.error.xPageUnreadable',
    { url },
    `${what}: the post page carried no readable post (HTTP ${status}; the site may have changed the page): ${url}`,
  );
}
