import { decodeHtmlEntities } from '../../htmlEntities';
import { fourChanUrl } from '../../../shared/linkSites/fourChanLinks';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost, XThread } from './xPosts';

const MEDIA_HOST = 'https://i.4cdn.org';
export const FOURCHAN_MAX_REPLIES = 100;
const REPLY_MAX_CHARS = 2_000;
const ORIGINAL_WIDTH = 2_560;
const PHONE_COPY_SIDE = 1_024;
const WORD_JOINER = String.fromCodePoint(0x2060);

function postNo(post: Json): string {
  const no = String(post.no ?? '');
  return /^[1-9]\d{0,11}$/.test(no) ? no : '';
}

const BLOCK_START = /^([ \t]*(?:(?:[-+*]|\d{1,9}[.)])[ \t]+)*)(?=>|#{1,6}(?:[ \t]|$)|[-=][-= \t]*$)/gm;

function keepLineMarks(text: string): string {
  return text.replace(BLOCK_START, `$1${WORD_JOINER}`);
}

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

function postName(post: Json): string {
  const capcode = str(post.capcode);
  return keepLineMarks([oneLine(str(post.name)), oneLine(str(post.trip)), capcode ? `## ${oneLine(capcode)}` : ''].filter(Boolean).join(' '));
}

function numberedName(post: Json): string {
  const id = oneLine(str(post.id));
  return [postName(post), id ? `(ID:${id})` : '', `No.${postNo(post)}`].filter(Boolean).join(' ');
}

function quotedPosts(post: Json, known: ReadonlySet<string>): string[] {
  const own = postNo(post);
  const found = [...str(post.com).matchAll(/href="#p(\d+)"/g)].map((match) => match[1]);
  return [...new Set(found)].filter((no) => known.has(no) && no !== own);
}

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

function quoteBlock(post: Json): string {
  const lines = `${numberedName(post)}: ${fourChanText(str(post.com))}`.split('\n');
  return lines.map((line) => `> ${line}`).join('\n');
}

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
  reply: string;
}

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
