import { setTimeout as sleep } from 'node:timers/promises';
import { parseZhihuUrl, type ZhihuLink } from '../../../shared/linkSites/zhihuLinks';
import { sendLog } from '../../helpers';
import { getSiteAccountStatus } from '../../siteAccounts';
import { SitePageTimeout, withAccountPage, withSitePage, type SitePage } from '../../sitePage';
import type { RecordedResponse } from '../../sitePageRecorder';
import { FlowUserError } from '../userError';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { PostLink, SiteReadOptions } from './postReader';
import { signedInOnlyError } from './readAccess';
import { fetchInPage, PAUSE_MS, readCommentsOnPage, ZHIHU_BAGS, type ZhihuComments } from './zhihuComments';
import { answerFromFeed, zhihuAnswers, zhihuPost, type ZhihuPageData } from './zhihuPosts';
import type { XThread } from './xPosts';
import type { XRead } from './xReader';

/*
 * Reads a Zhihu link in a hidden window (`sitePage.ts`): a script check in front of every page
 * answers anything that is not a browser 403. The page's own data holds the whole item for a
 * visitor. The sign-in in Settings (its own partition) adds comments and more of a question's
 * answers, so only a read that wants replies starts with it; each such read lands in the account's
 * own reading history, as opening the page does.
 */

/** Past the check a page shows its data within 3 s; the first one in a partition has to pass it. */
const PAGE_WAIT_MS = 25_000;
/** A question's answers the analysis reads, signed in. */
const MAX_ANSWERS = 20;
const FEED_PAGES = 3;

/** How a page answered: the item, or why there is none. */
export type ZhihuOutcome =
  | { state: 'post'; thread: XThread; comments: ZhihuComments }
  /** The site says there is no such item. */
  | { state: 'missing' }
  /** Its sign-in page, or words the page keeps for accounts. */
  | { state: 'signIn' }
  /** The check stayed up, or another refusal; `status` is the page's. */
  | { state: 'wall'; status: number }
  /** A page, but not with this item where it always is. */
  | { state: 'unreadable' };

/** Why a page holds no item. */
export type ZhihuNoPost = Exclude<ZhihuOutcome, { state: 'post' }>;

/** The item's fields a read uses: nothing of the viewer (votes, follows) or of the rest of the page. */
const ENTITY_KEYS = [
  'id', 'type', 'title', 'titleImage', 'content', 'detail', 'description', 'createdTime', 'created', 'publishedAt', 'voteupCount',
  'likeCount', 'reactionCount', 'commentCount', 'answerCount', 'answerType', 'articleType', 'forceLoginWhenClickReadMore', 'paidInfo',
  'isPaidVideo', 'attachment', 'video', 'viewPermission',
] as const;

/**
 * The script polled in the page: null until Zhihu's page (not its check) is there, then its path
 * and, when its data holds the item, the item. Told by the data's keys, never by the page's words.
 */
export function pageProbe({ kind, id }: Pick<ZhihuLink, 'kind' | 'id'>): string {
  return `(() => {
    if (!/(^|\\.)zhihu\\.com$/.test(location.hostname) || document.readyState === 'loading') return null;
    const path = location.pathname;
    const next = new URLSearchParams(location.search).get('next') || '';
    if (/^\\/(signin|account\\/unhuman)(\\/|$)/.test(path)) return JSON.stringify({ path, next });
    const el = document.getElementById('js-initialData');
    if (!el) return null;
    let page;
    try { page = JSON.parse(el.textContent || ''); } catch (e) { return null; }
    if (page.subAppName === 'errorpage') return JSON.stringify({ path, error: true });
    const state = page.initialState || {};
    const entities = state.entities || {};
    const KEYS = ${JSON.stringify(ENTITY_KEYS)};
    const pick = (o) => {
      const author = o.author && typeof o.author === 'object' ? { name: o.author.name } : o.author;
      return Object.assign(Object.fromEntries(KEYS.filter((k) => o[k] !== undefined).map((k) => [k, o[k]])), { author });
    };
    const found = (entities.${ZHIHU_BAGS[kind]} || {})['${id}'];
    // Still this item's address: its data may be one reload away.
    if (!found) return path.split('/').includes('${id}') ? null : JSON.stringify({ path });
    const out = { path, entity: pick(found), answers: [], users: {} };
    const asked = found.question && (found.question.id || found.question);
    const question = asked && ((entities.questions || {})[asked] || found.question);
    if (question && typeof question === 'object') out.question = { id: question.id, title: question.title };
    if (${kind === 'question'}) {
      const listed = (((state.question || {}).answers || {})['${id}'] || {}).ids || [];
      out.answers = listed.map((entry) => (entities.answers || {})[(entry && entry.target) || entry]).filter(Boolean).map(pick);
    }
    const origin = typeof found.originPin === 'string' ? (entities.pins || {})[found.originPin] : found.originPin;
    if (origin && Array.isArray(origin.content)) out.origin = pick(origin);
    for (const one of [found, origin].concat(out.answers)) {
      const token = one && one.author;
      if (typeof token === 'string' && (entities.users || {})[token]) out.users[token] = { name: entities.users[token].name };
    }
    return JSON.stringify(out);
  })()`;
}

/** What a page that never showed its data is: the check still up, and the status it answered with. */
const STUCK_PROBE = `(() => ({
  check: Boolean(document.getElementById('zh-zse-ck')),
  status: (performance.getEntriesByType('navigation')[0] || {}).responseStatus || 0,
}))()`;

async function stuckOutcome(page: SitePage): Promise<ZhihuNoPost> {
  const stuck = obj(await page.evaluate(STUCK_PROBE));
  const status = num(stuck?.status);
  if (stuck?.check === true) return { state: 'wall', status: status >= 400 ? status : 403 };
  return status >= 400 ? { state: 'wall', status } : { state: 'unreadable' };
}

/** The page's data, or why the page holds none of this item. */
async function pageData(page: SitePage, link: ZhihuLink, visitor: boolean): Promise<ZhihuPageData | ZhihuNoPost> {
  let raw: unknown;
  try {
    raw = await page.waitFor(pageProbe(link), PAGE_WAIT_MS);
  } catch (err) {
    if (err instanceof SitePageTimeout) return stuckOutcome(page);
    throw err;
  }
  const read = obj(JSON.parse(str(raw)));
  const path = str(read?.path);
  const entity = obj(read?.entity);
  if (entity) {
    // The text is there but Zhihu keeps it behind its sign-in: not a visitor's to read.
    if (visitor && entity.forceLoginWhenClickReadMore === true) return { state: 'signIn' };
    return {
      entity,
      question: obj(read?.question),
      answers: arr(read?.answers).map(obj).filter((answer): answer is Json => answer !== undefined),
      users: obj(read?.users) ?? {},
      origin: obj(read?.origin),
    };
  }
  if (path.startsWith('/account/unhuman')) return { state: 'wall', status: 403 };
  // Its error page goes on to the home page, which sends a visitor to sign in and come back to it:
  // a sign-in page that comes back anywhere else is the item's own.
  if (path.startsWith('/signin') && str(read?.next) !== '/') return { state: 'signIn' };
  // Zhihu's error page, or where it goes on to (an answer's question, the home page).
  const gone = read?.error === true || path === '/' || path.startsWith('/signin') || link.kind === 'answer';
  // Anywhere else (a question merged into another) is not Zhihu saying there is none.
  return { state: gone ? 'missing' : 'unreadable' };
}

const FEED_FIELDS = 'data[*].content,voteup_count,comment_count,paid_info,answer_type';

/** A question's answers, whole, in Zhihu's own order, from the list its page scrolls through (signed in only). */
async function feedAnswers(page: SitePage, questionId: string, limit: number, signal: AbortSignal | undefined): Promise<Json[]> {
  const base = `https://www.zhihu.com/api/v4/questions/${questionId}/feeds?`;
  const found = new Map<string, Json>();
  let url = `${base}include=${encodeURIComponent(FEED_FIELDS)}&limit=20&offset=0`;
  for (let pages = 0; pages < FEED_PAGES && url && found.size < limit; pages++) {
    if (pages > 0) await sleep(PAUSE_MS, undefined, { signal });
    const { status, body } = await fetchInPage(page, url, signal);
    if (status !== 200) break;
    for (const raw of arr(obj(body)?.data)) {
      const answer = answerFromFeed(raw);
      if (answer?.id) found.set(String(answer.id), answer);
    }
    const paging = obj(obj(body)?.paging);
    const next = str(paging?.next).replace(/^http:/i, 'https:');
    url = paging?.is_end === false && next.startsWith(base) ? next : '';
  }
  return [...found.values()].slice(0, limit);
}

/** A question and up to `limit` of its answers, each whole, on the sign-in's page; null when that page shows no question. */
export async function readZhihuAnswers(question: ZhihuLink, limit: number, signal?: AbortSignal): Promise<XThread | null> {
  return withAccountPage('zhihu', question.url, signal, async (page) => {
    const data = await pageData(page, question, false);
    if ('state' in data) return null;
    const listed = await feedAnswers(page, question.id, limit, signal);
    const answers = listed.length > 0 ? listed : data.answers.slice(0, limit);
    return { focal: zhihuPost('question', question.id, data), replies: zhihuAnswers(answers, question.id, data.users, false) };
  });
}

const NO_COMMENTS: ZhihuComments = { posts: [], needsSignIn: false };

async function readQuestion(page: SitePage, link: ZhihuLink, data: ZhihuPageData, visitor: boolean, signal: AbortSignal | undefined): Promise<ZhihuOutcome> {
  const listed = visitor ? [] : await feedAnswers(page, link.id, MAX_ANSWERS, signal);
  const answers = listed.length > data.answers.length ? listed : data.answers;
  const focal = zhihuPost('question', link.id, data);
  return {
    state: 'post',
    thread: { focal, replies: zhihuAnswers(answers, link.id, data.users) },
    comments: { posts: [], needsSignIn: visitor && focal.replyCount > answers.length },
  };
}

async function readOpenPage(
  page: SitePage,
  recorded: readonly RecordedResponse[],
  link: ZhihuLink,
  { account, comments, signal }: ZhihuPageOptions,
): Promise<ZhihuOutcome> {
  const visitor = !account;
  const data = await pageData(page, link, visitor);
  if ('state' in data) return data;
  const focal = zhihuPost(link.kind, link.id, data);
  if (!comments) return { state: 'post', thread: { focal, replies: [] }, comments: NO_COMMENTS };
  try {
    if (link.kind === 'question') return await readQuestion(page, link, data, visitor, signal);
    const read = focal.replyCount > 0
      ? await readCommentsOnPage(page, link, focal.link, recorded, { visitor, total: focal.replyCount, signal })
      : NO_COMMENTS;
    return { state: 'post', thread: { focal, replies: read.posts }, comments: read };
  } catch (err) {
    // A Stop is not an unreadable list: it ends the read.
    signal?.throwIfAborted();
    sendLog(`📘 [Zhihu] Comments unreadable: ${err instanceof Error ? err.message : String(err)}`);
    return { state: 'post', thread: { focal, replies: [] }, comments: NO_COMMENTS };
  }
}

export interface ZhihuPageOptions {
  /** The sign-in's page rather than a visitor's. */
  account: boolean;
  comments: boolean;
  signal?: AbortSignal;
}

/** One read of a link, on the visitor's partition or the sign-in's; a page that does not load is `unreadable`. */
export async function readZhihuPage(link: ZhihuLink, options: ZhihuPageOptions): Promise<ZhihuOutcome> {
  const open = options.account ? withAccountPage : withSitePage;
  try {
    return await open('zhihu', link.url, options.signal, (page, recorded) => readOpenPage(page, recorded, link, options));
  } catch (err) {
    options.signal?.throwIfAborted();
    sendLog(`📘 [Zhihu] The page was not read: ${err instanceof Error ? err.message : String(err)}`);
    return { state: 'unreadable' };
  }
}

/** The question an answer belongs to (its id), or why its page did not say. */
export type ZhihuAnswerQuestion = { state: 'question'; id: string } | ZhihuNoPost;

/**
 * The question an `/answer/<id>` link's answer belongs to, off a visitor's page. Only the question's
 * id is read, never the answer's text: an answer whose text is kept for accounts
 * (`forceLoginWhenClickReadMore`) still names its question to a visitor.
 */
export async function readZhihuAnswerQuestion(answer: ZhihuLink, signal?: AbortSignal): Promise<ZhihuAnswerQuestion> {
  try {
    return await withSitePage('zhihu', answer.url, signal, async (page): Promise<ZhihuAnswerQuestion> => {
      // Not as a visitor: the text the sign-in keeps is not read here, only the question it names.
      const data = await pageData(page, answer, false);
      if ('state' in data) return data;
      const id = String(data.question?.id ?? '');
      return /^\d+$/.test(id) ? { state: 'question', id } : { state: 'unreadable' };
    });
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`📘 [Zhihu] The answer's page was not read: ${err instanceof Error ? err.message : String(err)}`);
    return { state: 'unreadable' };
  }
}

function signInRequired(url: string, allowed: boolean): FlowUserError {
  if (!allowed) return signedInOnlyError('zhihu', url);
  return new FlowUserError(
    'flow.error.zhihuSignIn',
    { url },
    `Zhihu shows this to signed-in accounts only; sign in under Settings › Connectors › Zhihu: ${url}`,
  );
}

/** Whether Yobi holds a Zhihu sign-in; a status that cannot be read counts as none. */
async function isSignedIn(): Promise<boolean> {
  return getSiteAccountStatus('zhihu').catch(() => false);
}

/**
 * The item and, when `comments`, its comments (a question's: its answers); `value` null when there
 * is none, with the status that says why. Replies are read with the sign-in when there is one and
 * this read may use it; a forward reads as a visitor, and with the sign-in only what a visitor is
 * refused. `signal` (a flow's Stop) closes the hidden window.
 */
export async function readZhihuThread(target: PostLink, options: SiteReadOptions): Promise<XRead<XThread>> {
  const link = parseZhihuUrl(target.url);
  if (!link) return { status: 400, value: null };
  const { comments, signal } = options;
  const allowed = options.signedIn !== false;
  const signedIn = allowed && await isSignedIn();
  const order = !signedIn ? [false] : comments ? [true, false] : [false, true];
  let wall = 0;
  let signInWanted = false;
  let missing = false;
  for (const account of order) {
    const read = await readZhihuPage(link, { account, comments, signal });
    const who = account ? 'signed in' : 'as a visitor';
    if (read.state === 'post') {
      const { focal, replies } = read.thread;
      const more = read.comments.needsSignIn ? '; more with the Zhihu sign-in' : '';
      sendLog(`📘 [Zhihu] Read a ${link.kind} ${who} — ${focal.media.length + focal.quoteMedia.length} media, ${replies.length} of ${focal.replyCount} replies${more}`);
      return { status: 200, value: read.thread };
    }
    sendLog(`📘 [Zhihu] Nothing read ${who} (${read.state === 'wall' ? `HTTP ${read.status}` : read.state}): ${link.url}`);
    // The account's page is the last word; a visitor's may be all a visitor is told.
    if (read.state === 'missing' && account) return { status: 404, value: null };
    if (read.state === 'missing') missing = true;
    if (read.state === 'wall') wall = read.status;
    if (read.state === 'signIn') signInWanted = true;
  }
  if (missing) return { status: 404, value: null };
  if (signInWanted) throw signInRequired(link.url, allowed);
  return { status: wall || 200, value: null };
}
