import { setTimeout as sleep } from 'node:timers/promises';
import type { ZhihuKind, ZhihuLink } from '../../../shared/linkSites/zhihuLinks';
import { sendLog } from '../../helpers';
import type { SitePage } from '../../sitePage';
import type { RecordedResponse } from '../../sitePageRecorder';
import { arr, num, obj, str, type Json } from './jsonPick';
import { readZhihuHtml } from './zhihuHtml';
import { zhihuPhoto } from './zhihuPosts';
import type { XPost } from './xPosts';

/*
 * The comments under a Zhihu item, from the API its own page calls. An account's page may ask for
 * them itself, page after page. A visitor's page is refused all but an article's (`need_login`); a
 * pin's and a video's page shows a visitor its first ones all the same, and those are taken as the
 * page received them (`sitePageRecorder.ts`). An answer's page asks for none until a button is
 * pressed, and nothing is pressed here: a visitor gets none. Nothing is signed or forged either.
 */

const API = 'https://www.zhihu.com/api/v4/comment_v5';
/** A page of root comments is ten, whatever the limit asked. */
const MAX_PAGES = 3;
/** Roots whose replies are asked for, and how many of each are kept. */
const REPLY_ROOTS = 3;
export const REPLIES_PER_ROOT = 10;
/** Between the requests of one read. */
export const PAUSE_MS = 1_200;
/** Zhihu refuses an unsigned request now and then (`10003`) and answers it a moment later. */
const RETRY_MS = 1_500;
const FETCH_MS = 6_000;
/** No new request after this: with the last one's wait and the page's own, inside the hidden window's 60 s. */
const BUDGET_MS = 15_000;
/** How long the page's own comment answer may take. */
const OWN_ANSWER_MS = 6_000;
const OWN_POLL_MS = 250;

export const ZHIHU_BAGS = { answer: 'answers', article: 'articles', pin: 'pins', zvideo: 'zvideos', question: 'questions' } as const;

export interface ZhihuComments {
  posts: XPost[];
  /** There are comments Zhihu shows an account only. */
  needsSignIn: boolean;
}

interface RootComment {
  post: XPost;
  children: XPost[];
  /** Replies Zhihu has for it, shown or not. */
  childCount: number;
}

interface CommentPage {
  roots: RootComment[];
  /** Where the next page is; "" when this is the last. */
  next: string;
}

/** A comment as a reply; null for a deleted or folded one, and one with nothing in it. */
function comment(raw: unknown, link: string, root?: XPost): XPost | null {
  const node = obj(raw);
  const id = str(node?.id);
  if (!node || !/^\d+$/.test(id) || node.is_delete === true || node.collapsed === true) return null;
  const { text, images } = readZhihuHtml(str(node.content));
  if (!text && images.length === 0) return null;
  const answers = str(obj(node.reply_to_author)?.name) || (root?.name ?? '');
  const name = str(obj(node.author)?.name);
  const media = images.map(zhihuPhoto);
  return {
    id,
    author: '',
    // The analysis reads who and what: whom a reply answers is part of who.
    name: root && name && answers ? `${name} → ${answers}` : name,
    createdAt: num(node.created_time) * 1_000,
    text,
    link,
    image: media[0]?.image ?? '',
    replyCount: num(node.child_comment_count),
    likeCount: num(node.like_count),
    inReplyTo: root?.id ?? '',
    isRepost: false,
    media,
    quoteMedia: [],
  };
}

/** The next page's address, only when it is this API's own. */
function nextUrl(paging: Json | undefined): string {
  if (!paging || paging.is_end !== false) return '';
  const next = str(paging.next).replace(/^http:/i, 'https:');
  return next.startsWith(`${API}/`) ? next : '';
}

/** A page of root comments with the replies shown under each; null when the answer is something else. */
export function readZhihuComments(body: unknown, link: string): CommentPage | null {
  const answer = obj(body);
  if (!answer || !Array.isArray(answer.data)) return null;
  const roots = answer.data.flatMap((raw): RootComment[] => {
    const post = comment(raw, link);
    if (!post) return [];
    const children = arr(obj(raw)?.child_comments).flatMap((child) => comment(child, link, post) ?? []);
    return [{ post, children, childCount: post.replyCount }];
  });
  return { roots, next: nextUrl(obj(answer.paging)) };
}

/** Whether a refusal says the comments are for accounts (`need_login`), not a passing one. */
export function isLoginRefusal(body: unknown): boolean {
  const error = obj(obj(body)?.error);
  return error?.need_login === true || error?.code === 40_353;
}

interface PageAnswer {
  status: number;
  body: unknown;
}

function parse(text: unknown): unknown {
  try {
    return JSON.parse(str(text));
  } catch {
    return undefined;
  }
}

/**
 * The page's own request for an address: its cookies, no signature. Status 0 when it got no answer,
 * so what was read before it is kept; a Stop throws.
 */
export async function fetchInPage(page: SitePage, url: string, signal: AbortSignal | undefined): Promise<PageAnswer> {
  try {
    const raw = obj(await page.evaluate(`fetch(${JSON.stringify(url)}, { credentials: 'include', signal: AbortSignal.timeout(${FETCH_MS}) })
      .then((r) => r.text().then((text) => ({ status: r.status, text })))
      .catch(() => ({ status: 0, text: '' }))`));
    return { status: num(raw?.status), body: parse(raw?.text) };
  } catch {
    signal?.throwIfAborted();
    return { status: 0, body: undefined };
  }
}

async function fetchPatiently(page: SitePage, url: string, signal: AbortSignal | undefined): Promise<PageAnswer> {
  const first = await fetchInPage(page, url, signal);
  if (first.status !== 403 || isLoginRefusal(first.body)) return first;
  await sleep(RETRY_MS, undefined, { signal });
  return fetchInPage(page, url, signal);
}

/** The pages that ask for their first comments by themselves, refused or not. */
const ASKS_ITSELF: ReadonlySet<ZhihuKind> = new Set(['pin', 'zvideo', 'article']);

/** What the page received for its own first request; null when it made none in time. */
async function ownAnswer(link: ZhihuLink, recorded: readonly RecordedResponse[], postLink: string, signal: AbortSignal | undefined): Promise<CommentPage | null> {
  if (!ASKS_ITSELF.has(link.kind)) return null;
  const address = `${API}/${ZHIHU_BAGS[link.kind]}/${link.id}/root_comment?`;
  for (const until = Date.now() + OWN_ANSWER_MS; ;) {
    const answer = recorded.find((response) => response.status === 200 && response.url.startsWith(address));
    if (answer) return readZhihuComments(parse(answer.body), postLink);
    if (Date.now() >= until) return null;
    await sleep(OWN_POLL_MS, undefined, { signal });
  }
}

/** Each root followed by its replies; a comment two pages both hold is kept once. */
export function flatten(roots: readonly RootComment[]): XPost[] {
  const seen = new Set<string>();
  return roots.flatMap(({ post, children }) => [post, ...children.slice(0, REPLIES_PER_ROOT)]).filter(({ id }) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** The rest of the replies under the first roots that have more than the list showed. */
async function readReplies(page: SitePage, roots: RootComment[], link: string, until: number, signal: AbortSignal | undefined): Promise<void> {
  const open = roots.filter((root) => root.childCount > root.children.length).slice(0, REPLY_ROOTS);
  for (const root of open) {
    if (Date.now() >= until) return;
    await sleep(PAUSE_MS, undefined, { signal });
    const { status, body } = await fetchInPage(page, `${API}/comment/${root.post.id}/child_comment?order_by=ts&limit=20&offset=`, signal);
    if (status !== 200) return;
    const children = arr(obj(body)?.data).flatMap((child) => comment(child, link, root.post) ?? []);
    if (children.length > 0) root.children = children;
  }
}

/**
 * The comments, as far as this page is given them, of the `total` there are: an account's three
 * pages and more replies, a visitor's article the same, a visitor's pin and video the page's own
 * first ten, a visitor's answer none.
 */
export async function readCommentsOnPage(
  page: SitePage,
  link: ZhihuLink,
  postLink: string,
  recorded: readonly RecordedResponse[],
  { visitor, total, signal }: { visitor: boolean; total: number; signal?: AbortSignal },
): Promise<ZhihuComments> {
  const until = Date.now() + BUDGET_MS;
  const roots: RootComment[] = [];
  let url = `${API}/${ZHIHU_BAGS[link.kind]}/${link.id}/root_comment?order_by=score&limit=20&offset=`;
  for (let pages = 0; pages < MAX_PAGES && url && Date.now() < until; pages++) {
    if (pages > 0) await sleep(PAUSE_MS, undefined, { signal });
    const { status, body } = await fetchPatiently(page, url, signal);
    const read = status === 200 ? readZhihuComments(body, postLink) : null;
    if (!read) {
      const refused = isLoginRefusal(body);
      if (pages > 0) return { posts: flatten(roots), needsSignIn: refused };
      sendLog(`📘 [Zhihu] Comments refused to the page (HTTP ${status}${refused ? ', sign-in wanted' : ''})`);
      const own = visitor ? await ownAnswer(link, recorded, postLink, signal) : null;
      const posts = flatten(own?.roots ?? []);
      return { posts, needsSignIn: refused && posts.length < total };
    }
    roots.push(...read.roots);
    url = read.next;
  }
  await readReplies(page, roots, postLink, until, signal);
  return { posts: flatten(roots), needsSignIn: false };
}
