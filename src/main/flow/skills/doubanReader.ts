import { sendLog } from '../../helpers';
import { userAgentForUrl } from '../../userAgent';
import { doubanPostNumber, parseDoubanUrl, type DoubanLink } from '../../../shared/linkSites/doubanLinks';
import { doubanCommentPage, doubanReplies, type DoubanComment } from './doubanComments';
import { doubanPost, doubanSharedTopic, isDoubanPost } from './doubanPosts';
import { num, obj, str, type Json } from './jsonPick';
import type { PostLink, SiteReadOptions } from './postReader';
import type { XPost, XThread } from './xPosts';
import type { XRead } from './xReader';

const API = 'https://m.douban.com/rexxar/api/v2/';
const REFERER = 'https://m.douban.com/';
const REQUEST_TIMEOUT_MS = 20_000;

const COMMENT_PAGE_SIZE = 50;
const MAX_COMMENT_PAGES = 2;
const MAX_COMMENTS = 100;

const API_PATH = { review: 'review', topic: 'group/topic', note: 'note', status: 'status' } as const;

const CODE_NO_ROUTE = 404;

const CODE_WRITER_ONLY = 1059;

interface Answer {
  status: number;
  body: Json | undefined;
}

async function ask(path: string, signal: AbortSignal | undefined): Promise<Answer> {
  try {
    return await askOnce(path, signal);
  } catch (err) {
    signal?.throwIfAborted();
    if (!(err instanceof TypeError)) throw err;
    const cause = err.cause instanceof Error ? err.cause.message : '';
    sendLog(`🫘 [Douban] The API did not answer (${err.message}${cause ? `: ${cause}` : ''}) — asking once more`);
    return askOnce(path, signal);
  }
}

async function askOnce(path: string, signal: AbortSignal | undefined): Promise<Answer> {
  const url = `${API}${path}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': userAgentForUrl(url), Accept: 'application/json', Referer: REFERER },
    redirect: 'manual',
    signal: AbortSignal.any([AbortSignal.timeout(REQUEST_TIMEOUT_MS), ...(signal ? [signal] : [])]),
  });
  const text = await res.text();
  try {
    return { status: res.status, body: obj(JSON.parse(text)) };
  } catch {
    return { status: res.status, body: undefined };
  }
}

function apiPath(link: DoubanLink): string {
  return `${API_PATH[link.kind]}/${doubanPostNumber(link)}`;
}

interface Found {
  link: DoubanLink;
  post: Json;
}

async function findPost(link: DoubanLink, signal: AbortSignal | undefined): Promise<XRead<Found>> {
  const { status, body } = await ask(apiPath(link), signal);
  if (status === 200 && body && isDoubanPost(body, link)) return { status, value: { link, post: body } };
  const code = num(body?.code);
  sendLog(`🫘 [Douban] ${link.id} not shown (HTTP ${status}${code ? `, code ${code}` : ''})`);
  return { status: failureStatus(status, code, link), value: null };
}

function failureStatus(status: number, code: number, link: DoubanLink): number {
  if (status === 404 && (code === 0 || (code === CODE_NO_ROUTE && link.kind !== 'review'))) return 200;
  if (status === 403 && code === CODE_WRITER_ONLY) return 404;
  return status >= 300 && status < 400 ? 403 : status;
}

function writerId(post: Json): string {
  return str((obj(post.author) ?? obj(post.user))?.id);
}

async function behindStatus(found: Found, signal: AbortSignal | undefined): Promise<Found> {
  const topic = doubanSharedTopic(found.post);
  const link = topic ? parseDoubanUrl(`https://www.douban.com/topic/${topic}/`) : null;
  if (!link) return found;
  try {
    const { value } = await findPost(link, signal);
    return value && writerId(value.post) !== '' && writerId(value.post) === writerId(found.post) ? value : found;
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`🫘 [Douban] The topic ${found.link.id} shares is unreadable: ${err instanceof Error ? err.message : String(err)}`);
    return found;
  }
}

async function readComments({ link, post }: Found, postLink: string, signal: AbortSignal | undefined): Promise<XPost[]> {
  const op = writerId(post);
  const read: DoubanComment[] = [];
  let start: number | null = 0;
  try {
    for (let page = 0; page < MAX_COMMENT_PAGES && start !== null; page++) {
      const { status, body } = await ask(`${apiPath(link)}/comments?start=${start}&count=${COMMENT_PAGE_SIZE}`, signal);
      if (status !== 200 || !body) {
        sendLog(`🫘 [Douban] Comments not shown (HTTP ${status}, code ${num(body?.code)})`);
        break;
      }
      const { comments, next } = doubanCommentPage(body, { link: postLink, op });
      read.push(...comments);
      start = next;
    }
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`🫘 [Douban] Comments unreadable: ${err instanceof Error ? err.message : String(err)}`);
  }
  return doubanReplies(read, MAX_COMMENTS);
}

export async function readDoubanThread({ url }: PostLink, { comments, signal }: SiteReadOptions): Promise<XRead<XThread>> {
  const link = parseDoubanUrl(url);
  if (!link) return { status: 400, value: null };
  const read = await findPost(link, signal);
  if (!read.value) return { status: read.status, value: null };
  const found = await behindStatus(read.value, signal);
  const focal = doubanPost(found.post, found.link);
  const replies = comments && focal.replyCount > 0 ? await readComments(found, focal.link, signal) : [];
  sendLog(`🫘 [Douban] Read ${focal.id} — ${focal.media.length + focal.quoteMedia.length} media, ${replies.length} of ${focal.replyCount} comment(s)`);
  return { status: 200, value: { focal, replies } };
}
