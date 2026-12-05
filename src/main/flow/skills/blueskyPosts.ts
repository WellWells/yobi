import { blueskyPostUrl } from '../../../shared/linkSites/blueskyLinks';
import { blueskyEmbed, cdnPicture, type BlueskyVideo, type EmbedParts } from './blueskyMedia';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost } from './xPosts';

const SIGNED_IN_ONLY = '!no-unauthenticated';
const HIDDEN = '!hide';

const THREAD_POST = 'app.bsky.feed.defs#threadViewPost';
const QUOTED_POST = 'app.bsky.embed.record#viewRecord';
const QUOTED_GONE = new Set([
  'app.bsky.embed.record#viewNotFound',
  'app.bsky.embed.record#viewBlocked',
  'app.bsky.embed.record#viewDetached',
]);

export const NESTED_PARENTS = 3;
export const NESTED_PER_PARENT = 5;

function hasLabel(view: Json | undefined, value: string): boolean {
  return arr(view?.labels).some((label) => obj(label)?.val === value);
}

function signedInOnly(view: Json): boolean {
  return hasLabel(obj(view.author), SIGNED_IN_ONLY);
}

function shownToVisitors(view: Json): boolean {
  return !signedInOnly(view) && !hasLabel(view, HIDDEN) && !hasLabel(obj(view.author), HIDDEN);
}

function postKey(uri: string): { did: string; key: string } | null {
  const found = /^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([^/]+)$/.exec(uri);
  return found ? { did: found[1], key: found[2] } : null;
}

function accountOf(view: Json): { handle: string; name: string } {
  const author = obj(view.author);
  const did = str(author?.did);
  const handle = str(author?.handle);
  const named = handle && handle !== 'handle.invalid' ? handle : did;
  return { handle: named, name: str(author?.displayName).replace(/\s+/g, ' ').trim() || named };
}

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

function bare(address: string): string {
  return address.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/(?:\.{3,}|…)$/, '').replace(/\/$/, '').toLowerCase();
}

function isItsAddress(words: string, uri: string): boolean {
  const shown = bare(words);
  if (!shown.includes('.')) return false;
  let readable = uri;
  try {
    readable = decodeURI(uri);
  } catch {
  }
  return [uri, readable].some((address) => bare(address).startsWith(shown));
}

const JOINS_ADDRESS = /^[^\s.,!?;:)\]}'"]/;

function insideCharacter(bytes: Buffer, index: number): boolean {
  return index < bytes.length && (bytes[index] & 0xc0) === 0x80;
}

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

function unended(address: string): string {
  return address.replace(/[/.,!?;:)\]}'"]+$/, '');
}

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

export interface BlueskyRead {
  post: XPost;
  video?: BlueskyVideo;
  quoteVideo?: BlueskyVideo;
}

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
      audience: 'public',
    },
    ...(embed.video ? { video: embed.video } : {}),
    ...(quote.video ? { quoteVideo: quote.video } : {}),
  };
}

export type BlueskyAnswer =
  | { kind: 'post'; view: Json; thread: Json }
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
