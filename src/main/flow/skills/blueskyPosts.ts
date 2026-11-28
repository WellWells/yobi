import { blueskyPostUrl } from '../../../shared/linkSites/blueskyLinks';
import { blueskyEmbed, cdnPicture, type BlueskyVideo, type EmbedParts } from './blueskyMedia';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost } from './xPosts';

/*
 * Parsing what Bluesky's public API answers a visitor for a post (`app.bsky.feed.getPostThread`):
 * the post, the post it quotes, its replies. Every choice is on the `$type`, the record or a label's
 * value; nothing the site translates is read. Embeds are in `blueskyMedia.ts`.
 */

/** The author shows their posts to signed-in people only: the API hands them over all the same, so the rule is kept here. */
const SIGNED_IN_ONLY = '!no-unauthenticated';
/** A moderator's label for what no app shows. */
const HIDDEN = '!hide';

const THREAD_POST = 'app.bsky.feed.defs#threadViewPost';
const QUOTED_POST = 'app.bsky.embed.record#viewRecord';
/** A quoted post the API names but does not give: deleted, blocked, or detached by its author. */
const QUOTED_GONE = new Set([
  'app.bsky.embed.record#viewNotFound',
  'app.bsky.embed.record#viewBlocked',
  'app.bsky.embed.record#viewDetached',
]);

/** The most-liked replies that are read with their own replies, and how many of those each. */
export const NESTED_PARENTS = 3;
export const NESTED_PER_PARENT = 5;

function hasLabel(view: Json | undefined, value: string): boolean {
  return arr(view?.labels).some((label) => obj(label)?.val === value);
}

function signedInOnly(view: Json): boolean {
  return hasLabel(obj(view.author), SIGNED_IN_ONLY);
}

/** Whether a visitor of the site is shown this post or reply. */
function shownToVisitors(view: Json): boolean {
  return !signedInOnly(view) && !hasLabel(view, HIDDEN) && !hasLabel(obj(view.author), HIDDEN);
}

/** A post URI's parts; a list, feed or starter pack is not one. */
function postKey(uri: string): { did: string; key: string } | null {
  const found = /^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/.exec(uri);
  return found ? { did: found[1], key: found[2] } : null;
}

function accountOf(view: Json): { handle: string; name: string } {
  const author = obj(view.author);
  const did = str(author?.did);
  const handle = str(author?.handle);
  // A handle whose domain no longer names the account is no name of theirs.
  const named = handle && handle !== 'handle.invalid' ? handle : did;
  return { handle: named, name: str(author?.displayName).replace(/\s+/g, ' ').trim() || named };
}

/**
 * A post's id among all accounts': its key and its account. The key alone is its author's choosing,
 * and a video's address differs from another's in its query only: told by the key, a saved copy of
 * one post's video could answer for another's (`mediaSource`).
 */
function idOf(view: Json): string {
  const post = postKey(str(view.uri));
  return post ? `${post.key}-${post.did.replace(/^did:[a-z]+:/, '')}` : '';
}

function linkOf(view: Json): string {
  const post = postKey(str(view.uri));
  return post ? blueskyPostUrl(accountOf(view).handle || post.did, post.key) : '';
}

function createdAt(record: Json, view: Json): number {
  const at = Date.parse(str(record.createdAt) || str(view.indexedAt));
  return Number.isFinite(at) ? at : 0;
}

/** A shown address without what the app leaves out of it: its scheme, "www." and, when shortened, its end. */
function bare(address: string): string {
  return address.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/(?:\.{3,}|…)$/, '').replace(/\/$/, '').toLowerCase();
}

/** Whether a link's words are its address, whole or shortened ("bsky.app/settings/bet..."), rather than a name for it. */
function isItsAddress(words: string, uri: string): boolean {
  const shown = bare(words);
  if (!shown.includes('.')) return false;
  let readable = uri;
  try {
    readable = decodeURI(uri);
  } catch {
    // Not percent-encoded text: compared as it is.
  }
  return [uri, readable].some((address) => bare(address).startsWith(shown));
}

/** What an address must not run into: the next character would be read as part of it. */
const JOINS_ADDRESS = /^[^\s.,!?;:)\]}'"]/;

/** Whether a cut here would split a character (a range another client counted in something other than bytes). */
function insideCharacter(bytes: Buffer, index: number): boolean {
  return index < bytes.length && (bytes[index] & 0xc0) === 0x80;
}

/**
 * A record's text with its links whole: the app writes a long address shortened and keeps the real
 * one in a facet, whose range counts UTF-8 bytes. Words that are not the address stay before it.
 */
export function blueskyText(record: Json): string {
  let bytes = Buffer.from(str(record.text), 'utf8');
  const links = arr(record.facets).flatMap((raw) => {
    const facet = obj(raw);
    const start = obj(facet?.index)?.byteStart;
    const end = obj(facet?.index)?.byteEnd;
    const uri = arr(facet?.features).map(obj).filter((f) => f?.$type === 'app.bsky.richtext.facet#link').map((f) => str(f?.uri))[0] ?? '';
    if (!/^https?:\/\//i.test(uri) || !Number.isInteger(start) || !Number.isInteger(end)) return [];
    return [{ start: start as number, end: end as number, uri }];
  }).sort((a, b) => b.start - a.start);
  let from = bytes.length;
  // Last to first, so an earlier range still counts the same bytes.
  for (const { start, end, uri } of links) {
    if (start < 0 || end <= start || end > from || insideCharacter(bytes, start) || insideCharacter(bytes, end)) continue;
    const words = bytes.subarray(start, end).toString('utf8');
    const whole = isItsAddress(words, uri) ? uri : `${words} ${uri}`;
    const gap = JOINS_ADDRESS.test(bytes.subarray(end, end + 4).toString('utf8')) ? ' ' : '';
    bytes = Buffer.concat([bytes.subarray(0, start), Buffer.from(whole + gap, 'utf8'), bytes.subarray(end)]);
    from = start;
  }
  return bytes.toString('utf8').trim();
}

/** An address without the slash or the sentence's punctuation after it. */
function unended(address: string): string {
  return address.replace(/[/.,!?;:)\]}'"]+$/, '');
}

/** The text and the link card under it, unless the text already has the card's address. */
function textWithCard(text: string, card: EmbedParts['card']): string {
  if (!card) return text;
  const uri = unended(card.uri);
  if ((text.match(/https?:\/\/\S+/gi) ?? []).some((address) => unended(address) === uri)) return text;
  return [text, [card.title, card.uri].filter(Boolean).join('\n')].filter(Boolean).join('\n\n');
}

interface Quote {
  text: string;
  media: XMedia[];
  video?: BlueskyVideo;
}

/**
 * What a post quotes. A post: its words and media; one the API does not give, or whose author shows
 * it to signed-in people only, is its link alone. A feed, list or starter pack: its title.
 */
function quoteOf(view: Json | undefined): Quote {
  const none: Quote = { text: '', media: [] };
  if (!view) return none;
  const uri = postKey(str(view.uri));
  const linkOnly: Quote = { text: uri ? blueskyPostUrl(uri.did, uri.key) : '', media: [] };
  if (QUOTED_GONE.has(str(view.$type))) return linkOnly;
  if (view.$type !== QUOTED_POST) {
    return { ...none, text: (str(view.displayName) || str(view.name) || str(obj(view.record)?.name)).trim() };
  }
  if (!shownToVisitors(view)) return linkOnly;
  const record = obj(view.value) ?? {};
  const embed = blueskyEmbed(obj(arr(view.embeds)[0]), obj(record.embed), str(obj(view.author)?.did));
  const inner = postKey(str(embed.quote?.uri));
  const text = [textWithCard(blueskyText(record), embed.card), inner ? blueskyPostUrl(inner.did, inner.key) : ''].filter(Boolean).join('\n\n');
  return {
    text: `${accountOf(view).name}: ${text || linkOf(view)}`,
    media: embed.media,
    ...(embed.video ? { video: embed.video } : {}),
  };
}

function quoteLines(text: string): string {
  return text ? text.split('\n').map((line) => `> ${line}`).join('\n') : '';
}

/** A read post, and where the videos among its media come from: `blueskyVideo.ts` fills in their versions. */
export interface BlueskyRead {
  post: XPost;
  video?: BlueskyVideo;
  quoteVideo?: BlueskyVideo;
}

/** One post view (`app.bsky.feed.defs#postView`) as a post. */
export function blueskyPost(view: Json): BlueskyRead {
  const record = obj(view.record) ?? {};
  const { handle, name } = accountOf(view);
  const embed = blueskyEmbed(obj(view.embed), obj(record.embed), str(obj(view.author)?.did));
  const quote = quoteOf(embed.quote);
  const first = embed.media[0] ?? quote.media[0];
  return {
    post: {
      id: idOf(view),
      author: handle,
      name,
      createdAt: createdAt(record, view),
      text: [textWithCard(blueskyText(record), embed.card), quoteLines(quote.text)].filter(Boolean).join('\n\n'),
      link: linkOf(view),
      image: first?.image ?? cdnPicture(embed.card?.thumb),
      replyCount: num(view.replyCount),
      likeCount: num(view.likeCount),
      inReplyTo: postKey(str(obj(obj(record.reply)?.parent)?.uri))?.key ?? '',
      isRepost: false,
      media: embed.media,
      quoteMedia: quote.media,
      // Posts are public records; one for signed-in people only is refused before this.
      audience: 'public',
    },
    ...(embed.video ? { video: embed.video } : {}),
    ...(quote.video ? { quoteVideo: quote.video } : {}),
  };
}

/** What the thread answer holds for the linked post. */
export type BlueskyAnswer =
  | { kind: 'post'; view: Json; thread: Json }
  /** Deleted, blocked or hidden by a moderator: no app shows it. */
  | { kind: 'missing' }
  | { kind: 'signedInOnly' }
  | { kind: 'unreadable' };

export function blueskyAnswer(body: unknown): BlueskyAnswer {
  const thread = obj(obj(body)?.thread);
  if (thread?.$type === 'app.bsky.feed.defs#notFoundPost' || thread?.$type === 'app.bsky.feed.defs#blockedPost') return { kind: 'missing' };
  const view = obj(thread?.post);
  if (!thread || !view || typeof obj(view.record)?.text !== 'string' || !postKey(str(view.uri))) return { kind: 'unreadable' };
  if (signedInOnly(view)) return { kind: 'signedInOnly' };
  return shownToVisitors(view) ? { kind: 'post', view, thread } : { kind: 'missing' };
}

/** A reply as the analysis reads it: who, when and the words; one under another reply says whom it answers. */
function reply(view: Json, answering?: XPost): XPost {
  const record = obj(view.record) ?? {};
  const { handle, name } = accountOf(view);
  return {
    id: postKey(str(view.uri))?.key ?? '',
    author: handle,
    name: answering ? `${name} · reply to @${answering.author}` : name,
    createdAt: createdAt(record, view),
    text: blueskyText(record),
    link: linkOf(view),
    image: '',
    replyCount: num(view.replyCount),
    likeCount: num(view.likeCount),
    inReplyTo: postKey(str(obj(obj(record.reply)?.parent)?.uri))?.key ?? '',
    isRepost: false,
    media: [],
    quoteMedia: [],
  };
}

/**
 * The replies, most liked first (the API gives them in no order), the first few followed by their
 * own. Left out: what the site does not show a visitor, what the post's author hid (its thread
 * gate), and replies with no words.
 */
export function blueskyReplies(thread: Json): XPost[] {
  const gate = obj(obj(obj(thread.post)?.threadgate)?.record);
  const seen = new Set(arr(gate?.hiddenReplies).map(str));
  const under = (node: Json, answering?: XPost): Array<{ node: Json; post: XPost }> => arr(node.replies).flatMap((raw) => {
    const child = obj(raw);
    const view = obj(child?.post);
    if (!child || !view || child.$type !== THREAD_POST || !shownToVisitors(view)) return [];
    const uri = str(view.uri);
    const post = reply(view, answering);
    if (!uri || seen.has(uri) || !post.text) return [];
    seen.add(uri);
    return [{ node: child, post }];
  }).sort((a, b) => b.post.likeCount - a.post.likeCount);
  let parents = 0;
  return under(thread).flatMap(({ node, post }) => {
    const nested = parents < NESTED_PARENTS ? under(node, post).slice(0, NESTED_PER_PARENT) : [];
    if (nested.length > 0) parents += 1;
    return [post, ...nested.map((n) => n.post)];
  });
}
