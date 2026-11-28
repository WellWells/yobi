import { setTimeout as pause } from 'node:timers/promises';
import { sendLog } from '../../helpers';
import { fetchRawResponse } from '../../pageLoader';
import { userAgentForUrl } from '../../userAgent';
import { parseMastodonUrl, type MastodonLink } from '../../../shared/linkSites/mastodonLinks';
import { FlowUserError } from '../userError';
import { arr, obj, str, type Json } from './jsonPick';
import { acceptedQuote, isProxiedMedia, mastodonPost, mastodonReplies, sharedStatus, storedMediaUrl } from './mastodonPosts';
import { isStatus } from './mastodonStatus';
import type { PostLink, SiteReadOptions } from './postReader';
import { resolveShortLink, stayOnHosts } from './siteFetch';
import type { XPost, XThread } from './xPosts';
import type { XRead } from './xReader';

/*
 * Reads a Mastodon post as a visitor through the public API of the server the link names: the
 * status, then its context (the replies) when they are wanted. No other server is asked.
 */

async function askServer(link: MastodonLink, path: string, signal: AbortSignal | undefined): Promise<{ status: number; body: Json | undefined }> {
  const url = `https://${link.server}/api/v1/statuses/${path}`;
  const { status, text } = await fetchRawResponse(url, {
    headers: { 'User-Agent': userAgentForUrl(url), Accept: 'application/json' },
    validateRedirectHost: stayOnHosts('Mastodon', (host) => host === link.server),
    signal,
  });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    // Not an API answer (a maintenance or a firewall page): the status says what it is.
  }
  return { status, body: obj(body) };
}

const FILE_TYPES: ReadonlyArray<{ type: string; extension: RegExp }> = [
  { type: 'image', extension: /\.(?:jpe?g|png|webp|gif)$/i },
  { type: 'video', extension: /\.mp4$/i },
];

/** A server answers only once it has fetched the file, which for a long video takes longer than one request waits. */
const COPY_WAIT_MS = 45_000;
const COPY_PAUSE_MS = 3_000;
/** Still fetching it (or another request is): asked again. Any other answer is final. */
const STILL_FETCHING = /did not answer within|answered 5\d\d$/;

/** Where the server's redirect leads once it has the file; "" when it does not give one. */
async function storedFile(server: string, address: string, signal: AbortSignal | undefined): Promise<string> {
  const deadline = Date.now() + COPY_WAIT_MS;
  for (;;) {
    try {
      return storedMediaUrl(server, await resolveShortLink(address, signal));
    } catch (err) {
      signal?.throwIfAborted();
      const reason = err instanceof Error ? err.message : String(err);
      if (!STILL_FETCHING.test(reason) || Date.now() + COPY_PAUSE_MS > deadline) {
        sendLog(`🐘 [Mastodon] ${server} did not give a file: ${reason}`);
        return '';
      }
    }
    await pause(COPY_PAUSE_MS, undefined, { signal }).catch(() => {});
    signal?.throwIfAborted();
  }
}

/**
 * An old post of another server: the copy is dropped after a while, and its address is the
 * server's redirect, which fetches it again and leads to the file. A download follows no redirect,
 * so the file's own address is read here; one the server does not give is left out.
 */
async function resolveAttachment(attachment: Json, server: string, signal: AbortSignal | undefined): Promise<Json> {
  // Sound is not taken (`statusMedia`), so it is not asked for.
  if (!isProxiedMedia(server, attachment.url) || str(attachment.type) === 'audio') return attachment;
  const resolve = async (value: unknown): Promise<string> =>
    isProxiedMedia(server, value) ? storedFile(server, str(value), signal) : str(value);
  // In turn: the first request is what makes the server fetch the file.
  const url = await resolve(attachment.url);
  if (!url) return { ...attachment, url: null };
  // A copy it dropped may also have lost its kind ("unknown"); the file's name says it.
  const path = new URL(url).pathname;
  const type = str(attachment.type) === 'unknown'
    ? FILE_TYPES.find((entry) => entry.extension.test(path))?.type ?? 'unknown'
    : attachment.type;
  return { ...attachment, type, url, preview_url: await resolve(attachment.preview_url) };
}

async function withStoredMedia(status: Json, server: string, signal: AbortSignal | undefined): Promise<Json> {
  const attachments = arr(status.media_attachments).flatMap((raw) => {
    const attachment = obj(raw);
    return attachment ? [attachment] : [];
  });
  return { ...status, media_attachments: await Promise.all(attachments.map((attachment) => resolveAttachment(attachment, server, signal))) };
}

/** The post and the one it quotes; a quoted post's own quote is not shown, so its files are not asked for. */
async function withEveryFile(status: Json, server: string, signal: AbortSignal | undefined): Promise<Json> {
  const quote = acceptedQuote(status);
  const stored = await withStoredMedia(status, server, signal);
  if (!quote) return stored;
  return { ...stored, quote: { ...obj(status.quote), quoted_status: await withStoredMedia(quote, server, signal) } };
}

/** The replies, or none when the server does not give them: the post is read all the same. */
async function readReplies(link: MastodonLink, statusId: string, signal: AbortSignal | undefined): Promise<XPost[]> {
  try {
    const { status, body } = await askServer(link, `${statusId}/context`, signal);
    if (status === 200 && body) return mastodonReplies(body, statusId, link.server);
    sendLog(`🐘 [Mastodon] Replies of ${link.id} not shown (HTTP ${status})`);
  } catch (err) {
    signal?.throwIfAborted();
    sendLog(`🐘 [Mastodon] Replies of ${link.id} unreadable: ${err instanceof Error ? err.message : String(err)}`);
  }
  return [];
}

/**
 * The post, with its replies when `comments`; `value` null when there is none. `signal` (a flow's
 * Stop) aborts the request in flight.
 */
export async function readMastodonThread({ url }: Pick<PostLink, 'url'>, { comments, signal }: Pick<SiteReadOptions, 'comments' | 'signal'>): Promise<XRead<XThread>> {
  const link = parseMastodonUrl(url);
  if (!link) return { status: 400, value: null };
  const { status, body } = await askServer(link, link.statusId, signal);
  if (status !== 200) {
    sendLog(`🐘 [Mastodon] Post ${link.id} not shown (HTTP ${status})`);
    // 410: a server that closed, or a post it remembers removing.
    return { status: status === 410 ? 404 : status, value: null };
  }
  if (!body || !isStatus(body)) {
    throw new FlowUserError('flow.error.xPageUnreadable', { url: link.url }, `${link.server} answered something other than a post (the site may have changed its API)`);
  }
  // A boost's replies and files are the shared post's.
  const shared = sharedStatus(body);
  const stored = await withEveryFile(shared, link.server, signal);
  const post = { ...mastodonPost(stored, link.server), isRepost: shared !== body };
  const replies = comments ? await readReplies(link, str(shared.id), signal) : [];
  const focal = { ...post, replyCount: Math.max(post.replyCount, replies.length) };
  sendLog(`🐘 [Mastodon] Read ${link.server} — ${focal.media.length + focal.quoteMedia.length} media, ${replies.length} replies`);
  return { status: 200, value: { focal, replies } };
}
