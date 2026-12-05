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

const PAGE_WAIT_MS = 25_000;
const MAX_ANSWERS = 20;
const FEED_PAGES = 3;

export type ZhihuOutcome =
  | { state: 'post'; thread: XThread; comments: ZhihuComments }
  | { state: 'missing' }
  | { state: 'signIn' }
  | { state: 'wall'; status: number }
  | { state: 'unreadable' };

export type ZhihuNoPost = Exclude<ZhihuOutcome, { state: 'post' }>;

const ENTITY_KEYS = [
  'id', 'type', 'title', 'titleImage', 'content', 'detail', 'description', 'createdTime', 'created', 'publishedAt', 'voteupCount',
  'likeCount', 'reactionCount', 'commentCount', 'answerCount', 'answerType', 'articleType', 'forceLoginWhenClickReadMore', 'paidInfo',
  'isPaidVideo', 'attachment', 'video', 'viewPermission',
] as const;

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
  if (path.startsWith('/signin') && str(read?.next) !== '/') return { state: 'signIn' };
  const gone = read?.error === true || path === '/' || path.startsWith('/signin') || link.kind === 'answer';
  return { state: gone ? 'missing' : 'unreadable' };
}

const FEED_FIELDS = 'data[*].content,voteup_count,comment_count,paid_info,answer_type';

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
    signal?.throwIfAborted();
    sendLog(`📘 [Zhihu] Comments unreadable: ${err instanceof Error ? err.message : String(err)}`);
    return { state: 'post', thread: { focal, replies: [] }, comments: NO_COMMENTS };
  }
}

export interface ZhihuPageOptions {
  account: boolean;
  comments: boolean;
  signal?: AbortSignal;
}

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

export type ZhihuAnswerQuestion = { state: 'question'; id: string } | ZhihuNoPost;

export async function readZhihuAnswerQuestion(answer: ZhihuLink, signal?: AbortSignal): Promise<ZhihuAnswerQuestion> {
  try {
    return await withSitePage('zhihu', answer.url, signal, async (page): Promise<ZhihuAnswerQuestion> => {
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

async function isSignedIn(): Promise<boolean> {
  return getSiteAccountStatus('zhihu').catch(() => false);
}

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
    if (read.state === 'missing' && account) return { status: 404, value: null };
    if (read.state === 'missing') missing = true;
    if (read.state === 'wall') wall = read.status;
    if (read.state === 'signIn') signInWanted = true;
  }
  if (missing) return { status: 404, value: null };
  if (signInWanted) throw signInRequired(link.url, allowed);
  return { status: wall || 200, value: null };
}
