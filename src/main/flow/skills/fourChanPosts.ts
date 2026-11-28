import { decodeHtmlEntities } from '../../htmlEntities';
import { fourChanUrl } from '../../../shared/linkSites/fourChanLinks';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost, XThread } from './xPosts';

/*
 * Parsing a thread 4chan's API answers (`/<board>/thread/<no>.json`): a flat list, the opening post
 * first, replies naming the posts they answer by `href="#p<no>"` inside their HTML. Nobody has an
 * account, so a post's number is what others call it by. Fields a post does not have are absent.
 */

/** The only host media URLs are built on. */
const MEDIA_HOST = 'https://i.4cdn.org';
/** Replies the analysis reads; the row's `analysisReplies`. */
export const FOURCHAN_MAX_REPLIES = 100;
/** The site's own limit for one post on most boards. */
const REPLY_MAX_CHARS = 2_000;
/**
 * The width an original is listed at next to a smaller copy: over what LINE and an analysis take
 * (the copy), within what Telegram, the desktop chat and this computer do (the original).
 */
const ORIGINAL_WIDTH = 2_560;
/** The longer side of the JPEG the site makes for phones (`m_img`, some boards only). */
const PHONE_COPY_SIDE = 1_024;
/** Nobody sees it, and a line that starts with it starts no Markdown block. */
const WORD_JOINER = String.fromCodePoint(0x2060);

/** A post number; "" when it is not one. */
function postNo(post: Json): string {
  const no = String(post.no ?? '');
  return /^[1-9]\d{0,11}$/.test(no) ? no : '';
}

/**
 * What opens a block at a line's start: a ">" (a list marker may come first), a heading's "#"s, or
 * a rule of "-" or "=", which also makes a heading of the line above.
 */
const BLOCK_START = /^([ \t]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+)*)(?=>|#{1,6}(?:[ \t]|$)|[-=][-= \t]*$)/gm;

/**
 * A ">" that starts a line is 4chan's own quoting (">text", ">>123"), a "#" usually code. Markdown
 * would read the one as a block quote and pull the next line in, the other as a heading, so each
 * gets a word joiner before it. A line that has one already is left alone.
 */
function keepLineMarks(text: string): string {
  return text.replace(BLOCK_START, `$1${WORD_JOINER}`);
}

/**
 * A post's HTML as the text it shows: line breaks and code kept, the breaks the site puts inside
 * long words and links taken out, ">>123" as written.
 */
export function fourChanText(html: string): string {
  const text = html
    .replace(/(<br\s*\/?>)[\r\n]+/gi, '$1')
    .replace(/[\r\n]+/g, ' ')
    .replace(/<wbr\s*\/?>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<pre\b[^>]*>/gi, '\n')
    .replace(/<\/pre>/gi, '\n')
    .replace(/<[^>]*>/g, '');
  const tidy = decodeHtmlEntities(text).replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n');
  return keepLineMarks(tidy.replace(/^\n+/, '').trimEnd());
}

function oneLine(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

/** The name as the post shows it: free text, with the tripcode and the staff's mark when it has them. */
function postName(post: Json): string {
  const capcode = str(post.capcode);
  return keepLineMarks([oneLine(str(post.name)), oneLine(str(post.trip)), capcode ? `## ${oneLine(capcode)}` : ''].filter(Boolean).join(' '));
}

/**
 * The name with the post's number, what a ">>123" in another post means, and the poster's id where
 * the board shows one (the same for all their posts in the thread).
 */
function numberedName(post: Json): string {
  const id = oneLine(str(post.id));
  return [postName(post), id ? `(ID:${id})` : '', `No.${postNo(post)}`].filter(Boolean).join(' ');
}

/** The posts of this thread a post answers (`href="#p<no>"`); a link to another thread is not one. */
function quotedPosts(post: Json, known: ReadonlySet<string>): string[] {
  const own = postNo(post);
  const found = [...str(post.com).matchAll(/href="#p(\d+)"/g)].map((match) => match[1]);
  return [...new Set(found)].filter((no) => known.has(no) && no !== own);
}

/**
 * The opening post's one file; none when it was deleted or put behind a spoiler. A video is silent
 * on every board read (`webm_audio` is off on all of them), so it is a GIF to the rest: no MP3 is
 * offered. A webm, which LINE and Telegram do not play, is its still. A photo comes with the
 * site's phone copy where there is one: LINE takes its picture only up to 1 MB.
 */
export function fourChanMedia(post: Json, board: string): XMedia[] {
  if (post.filedeleted || post.spoiler) return [];
  const tim = String(post.tim ?? '');
  const ext = str(post.ext).toLowerCase();
  const width = num(post.w);
  const height = num(post.h);
  if (!/^\d{10,20}$/.test(tim) || width <= 0 || height <= 0) return [];
  const file = `${MEDIA_HOST}/${board}/${tim}${ext}`;
  const still = { url: `${MEDIA_HOST}/${board}/${tim}s.jpg`, width: num(post.tn_w), height: num(post.tn_h) };
  const photo: XMedia = { kind: 'photo', image: file, width, height, durationMs: 0, variants: [] };
  const original = { url: file, width: ORIGINAL_WIDTH, height: Math.round((height * ORIGINAL_WIDTH) / width) };
  switch (ext) {
    case '.jpg':
    case '.jpeg':
    case '.png': {
      if (post.m_img !== 1) return [photo];
      const scale = Math.min(1, PHONE_COPY_SIDE / Math.max(width, height));
      const phone = { url: `${MEDIA_HOST}/${board}/${tim}m.jpg`, width: Math.round(width * scale), height: Math.round(height * scale) };
      return [{ ...photo, copies: [phone, original] }];
    }
    case '.gif':
      return [{ ...photo, copies: [still, original] }];
    case '.webm':
      return [{ kind: 'photo', image: still.url, width: still.width, height: still.height, durationMs: 0, variants: [] }];
    case '.mp4': {
      const sizeBytes = num(post.fsize);
      const variant = { url: file, bitrate: 0, width, height, ...(sizeBytes > 0 ? { sizeBytes } : {}) };
      return [{ kind: 'gif', image: still.url, width, height, durationMs: 0, variants: [variant] }];
    }
    default:
      return [];
  }
}

function clip(text: string): string {
  const chars = Array.from(text);
  return chars.length > REPLY_MAX_CHARS ? `${chars.slice(0, REPLY_MAX_CHARS).join('')}…` : text;
}

/** Nobody has a handle and nothing is voted on: what every post of a thread has in common. */
const ANONYMOUS = { author: '', likeCount: 0, isRepost: false } as const;

function replyPost(post: Json, board: string, thread: string, known: ReadonlySet<string>): XPost {
  const no = postNo(post);
  return {
    ...ANONYMOUS,
    quoteMedia: [],
    id: no,
    name: numberedName(post),
    createdAt: num(post.time) * 1_000,
    text: clip(fourChanText(str(post.com))),
    link: fourChanUrl(board, thread, no),
    image: '',
    replyCount: 0,
    inReplyTo: quotedPosts(post, known)[0] ?? thread,
    media: [],
  };
}

/**
 * Which replies the analysis reads: every one with words, or past `FOURCHAN_MAX_REPLIES` the linked
 * one, those the most other posts answer, then the earliest. In the thread's order, the linked
 * one first. Counts each answering post once, however often it repeats the number.
 */
export function pickReplies(posts: readonly Json[], linked: string, max = FOURCHAN_MAX_REPLIES): Json[] {
  const known = new Set(posts.map(postNo).filter(Boolean));
  const answers = new Map<string, number>();
  for (const post of posts) {
    for (const no of quotedPosts(post, known)) answers.set(no, (answers.get(no) ?? 0) + 1);
  }
  const weight = (post: Json): number => (postNo(post) === linked ? Infinity : answers.get(postNo(post)) ?? 0);
  const replies = posts.slice(1).filter((post) => postNo(post) && fourChanText(str(post.com)));
  const place = new Map(replies.map((post, index) => [post, index]));
  const byPlace = (a: Json, b: Json): number => (place.get(a) ?? 0) - (place.get(b) ?? 0);
  const kept = [...replies]
    .sort((a, b) => (weight(b) === weight(a) ? byPlace(a, b) : weight(b) - weight(a)))
    .slice(0, max)
    .sort(byPlace);
  return [...kept.filter((post) => postNo(post) === linked), ...kept.filter((post) => postNo(post) !== linked)];
}

/** The reply a link points at, under the opening post's own text: "> name: text". */
function quoteBlock(post: Json): string {
  const lines = `${numberedName(post)}: ${fourChanText(str(post.com))}`.split('\n');
  return lines.map((line) => `> ${line}`).join('\n');
}

/** The posts of an API answer for this thread; null when it is anything else. */
export function threadPosts(answer: unknown, thread: string): Json[] | null {
  const posts = arr(obj(answer)?.posts).flatMap((raw) => {
    const post = obj(raw);
    return post ? [post] : [];
  });
  const [opening] = posts;
  return opening && postNo(opening) === thread && num(opening.resto) === 0 ? posts : null;
}

export interface FourChanThreadRef {
  board: string;
  thread: string;
  /** The reply the link points at; "" for the thread itself. */
  reply: string;
}

/**
 * The thread as a post: the opening post and, when `comments`, its replies. A forward shows no
 * replies, so a link to one quotes it under the opening post; an analysis puts it first and calls
 * the opening post by its number, as the replies do.
 */
export function fourChanThread(posts: readonly Json[], { board, thread, reply }: FourChanThreadRef, comments: boolean): XThread {
  const [opening] = posts;
  const known = new Set(posts.map(postNo).filter(Boolean));
  const linked = reply ? posts.slice(1).find((post) => postNo(post) === reply) : undefined;
  const media = fourChanMedia(opening, board);
  const text = [oneLine(str(opening.sub)), fourChanText(str(opening.com))].filter(Boolean).join('\n\n');
  const quote = !comments && linked && fourChanText(str(linked.com)) ? quoteBlock(linked) : '';
  const focal: XPost = {
    ...ANONYMOUS,
    quoteMedia: [],
    id: `${board}-${thread}`,
    name: comments ? numberedName(opening) : postName(opening),
    createdAt: num(opening.time) * 1_000,
    text: [keepLineMarks(text), quote].filter(Boolean).join('\n\n'),
    link: fourChanUrl(board, thread, linked ? reply : ''),
    image: media[0]?.image ?? '',
    replyCount: num(opening.replies),
    inReplyTo: '',
    media,
  };
  const replies = comments ? pickReplies(posts, reply).map((post) => replyPost(post, board, thread, known)) : [];
  return { focal, replies };
}
