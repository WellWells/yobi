import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { odyseeClaimUri } from '../../../shared/linkSites/odyseeLinks';
import { FlowUserError } from '../userError';
import { obj, type Json } from './jsonPick';
import {
  ARTICLE_MAX_BYTES, ODYSEE_REFERER, articleUrl, coverUrl, mediaFile, odyseePost, readOdyseeComments, readResolve,
  type OdyseeComments, type OdyseeResolved,
}from './odyseePosts';
import type { PostLink, SiteReadOptions } from './postReader';
import { stayOnHosts } from './siteFetch';
import type { XThread } from './xPosts';
import type { XRead } from './xReader';

const RESOLVE_API = 'https://api.na-backend.odysee.com/api/v1/proxy?m=resolve';
const COMMENTS_API = 'https://comments.odysee.tv/api/v2?m=comment.List';
const stayOnOdysee = stayOnHosts('Odysee', (host) => /(?:^|\.)odysee\.(?:com|tv)$/i.test(host));
const COMMENTS = 50;
const SORT_BEST = 3;
const FILE_TIMEOUT_MS = 20_000;
const RETRY_AFTER_MS = 1_500;

function parseJson(text: string): Json | undefined {
  try {
    return obj(JSON.parse(text));
  } catch {
    return undefined;
  }
}

function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function reasonOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function rpc(url: string, method: string, params: Json, signal: AbortSignal | undefined): Promise<{ status: number; body: Json | undefined }> {
  const { status, text } = await fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), Accept: 'application/json' },
    post: { contentType: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', method, params, id: 1 }) },
    validateRedirectHost: stayOnOdysee,
    signal,
  });
  return { status, body: status === 200 ? parseJson(text) : undefined };
}

interface Resolved {
  status: number;
  answer: OdyseeResolved;
}

async function resolveOnce(uri: string, signal: AbortSignal | undefined): Promise<Resolved> {
  const { status, body } = await rpc(RESOLVE_API, 'resolve', { urls: [uri] }, signal);
  if (status !== 200) return { status, answer: { kind: status >= 500 ? 'failed' : 'other', what: `HTTP ${status}` } };
  return { status, answer: readResolve(body, uri) };
}

async function resolveClaim(uri: string, signal: AbortSignal | undefined): Promise<Resolved> {
  let wasMissing = false;
  try {
    const first = await resolveOnce(uri, signal);
    if (first.answer.kind !== 'missing' && first.answer.kind !== 'failed') return first;
    wasMissing = first.answer.kind === 'missing';
    sendLog(`🚀 [Odysee] ${first.answer.kind === 'missing' ? 'Not found' : `No answer: ${first.answer.what}`} — asking once more`);
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`🚀 [Odysee] The API did not answer (${reasonOf(err)}) — asking once more`);
  }
  await pause(RETRY_AFTER_MS, signal);
  const second = await resolveOnce(uri, signal);
  return second.answer.kind === 'missing' && !wasMissing ? { ...second, answer: { kind: 'failed', what: 'an error, then "not found"' } } : second;
}

function fileSignal(signal: AbortSignal | undefined): AbortSignal {
  return AbortSignal.any([AbortSignal.timeout(FILE_TIMEOUT_MS), ...(signal ? [signal] : [])]);
}

function fetchFile(url: string, method: 'GET' | 'HEAD', signal: AbortSignal | undefined): Promise<Response> {
  return fetch(url, {
    method,
    headers: { 'User-Agent': userAgentForUrl(url), Referer: ODYSEE_REFERER },
    redirect: 'manual',
    signal: fileSignal(signal),
  });
}

async function askForFile(url: string | null, signal: AbortSignal | undefined): Promise<boolean> {
  if (!url) return false;
  try {
    const { status } = await fetchFile(url, 'HEAD', signal);
    const refused = [401, 403, 404, 410, 451].includes(status);
    if (refused) sendLog(`🚀 [Odysee] The post's file is refused (HTTP ${status})`);
    return refused;
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`🚀 [Odysee] The post's file did not answer: ${reasonOf(err)}`);
    return false;
  }
}

async function cappedText(res: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for await (const chunk of (res.body ?? []) as AsyncIterable<Uint8Array>) {
    bytes += chunk.length;
    if (bytes > ARTICLE_MAX_BYTES) throw new Error(`over ${ARTICLE_MAX_BYTES} bytes`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readArticle(url: string | null, signal: AbortSignal | undefined): Promise<string> {
  if (!url) return '';
  try {
    let res = await fetchFile(url, 'GET', signal);
    if (res.status === 429) {
      await askForFile(url, signal);
      res = await fetchFile(url, 'GET', signal);
    }
    if (res.status === 200 && /^text\/markdown\b/i.test(res.headers.get('content-type') ?? '')) return await cappedText(res);
    sendLog(`🚀 [Odysee] The article's text was not given (HTTP ${res.status})`);
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`🚀 [Odysee] The article's text was not read: ${reasonOf(err)}`);
  }
  return '';
}

async function checkedCover(url: string, signal: AbortSignal | undefined): Promise<string> {
  if (!url) return '';
  try {
    const res = await fetch(url, { headers: { 'User-Agent': userAgentForUrl(url) }, redirect: 'manual', signal: fileSignal(signal) });
    const isPicture = res.status === 200 && /^image\/(?:jpeg|png)\b/i.test(res.headers.get('content-type') ?? '');
    await res.body?.cancel();
    if (isPicture) return url;
    sendLog(`🚀 [Odysee] The cover does not answer (HTTP ${res.status})`);
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`🚀 [Odysee] The cover does not answer: ${reasonOf(err)}`);
  }
  return '';
}

async function readComments(claimId: string, link: string, signal: AbortSignal | undefined): Promise<OdyseeComments> {
  try {
    const { status, body } = await rpc(COMMENTS_API, 'comment.List', { claim_id: claimId, page: 1, page_size: COMMENTS, sort_by: SORT_BEST }, signal);
    const read = body ? readOdyseeComments(body, link) : null;
    if (read) return read;
    sendLog(`🚀 [Odysee] Comments not shown (HTTP ${status})`);
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`🚀 [Odysee] Comments unreadable: ${reasonOf(err)}`);
  }
  return { total: 0, replies: [] };
}

export async function readOdyseeThread(link: PostLink, { comments, signal }: SiteReadOptions): Promise<XRead<XThread>> {
  const uri = odyseeClaimUri(link.url);
  if (!uri) return { status: 400, value: null };
  let resolved: Resolved;
  try {
    resolved = await resolveClaim(uri, signal);
  } catch (err) {
    signal?.throwIfAborted();
    throw new FlowUserError('flow.error.xPageUnreadable', { url: link.url }, `Odysee's API did not answer: ${reasonOf(err)}`);
  }
  const { status, answer } = resolved;
  if (answer.kind !== 'post') {
    sendLog(`🚀 [Odysee] No post at ${link.id}: ${answer.kind === 'missing' ? 'not found' : answer.what}`);
    if (answer.kind === 'missing') return { status: 404, value: null };
    if (status === 404) throw new FlowUserError('flow.error.xPageUnreadable', { url: link.url }, `Odysee's API answered HTTP ${status}`);
    return { status, value: null };
  }
  const { claim, isRepost } = answer;
  const file = mediaFile(claim);
  const asked = file && !(comments && file.kind === 'video') ? file.url : null;
  const [article, image, fileRefused, read] = await Promise.all([
    readArticle(articleUrl(claim), signal),
    checkedCover(coverUrl(claim), signal),
    askForFile(asked, signal),
    comments ? readComments(String(claim.claim_id), link.url, signal) : null,
  ]);
  const focal = odyseePost(claim, { isRepost, article, image, fileRefused, userAgent: userAgentForUrl(ODYSEE_REFERER) });
  if (read) focal.replyCount = read.total;
  const replies = read?.replies ?? [];
  sendLog(`🚀 [Odysee] Read — ${focal.media.length} media, ${replies.length} comment(s)`);
  return { status: 200, value: { focal, replies } };
}
