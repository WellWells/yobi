import { load, type Cheerio, type CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import { MATTERS_ORIGIN, mattersArticleUrl } from '../../../shared/linkSites/mattersLinks';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost } from './xPosts';
import { tidyPostText } from './postText';

const PHOTO_HOST = 'assets.matters.news';
const IMAGE_DELIVERY = { host: 'imagedelivery.net', path: '/kDRCweMmqLnTPNlbum-pYA/' } as const;
const NOT_FOUND_CODES = new Set(['ARTICLE_NOT_FOUND', 'ENTITY_NOT_FOUND']);
const MAX_COMMENT_CHARS = 300;
const BLOCKS = 'p, div, h1, h2, h3, h4, h5, h6, ul, ol, table, tr, blockquote, pre, hr, figure, figcaption';

export function mattersPhotoUrl(raw: string | undefined): string {
  const given = (raw ?? '').trim();
  try {
    const url = new URL(given.startsWith('//') ? `https:${given}` : given);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    if (url.hostname === PHOTO_HOST) return url.toString();
    return url.hostname === IMAGE_DELIVERY.host && url.pathname.startsWith(IMAGE_DELIVERY.path) ? url.toString() : '';
  } catch {
    return '';
  }
}

function photos($: CheerioAPI, body: Cheerio<Element>): XMedia[] {
  const seen = new Set<string>();
  return body.find('img').toArray().flatMap((img): XMedia[] => {
    const url = mattersPhotoUrl($(img).attr('src'));
    if (!url || seen.has(url)) return [];
    seen.add(url);
    return [{ kind: 'photo', image: url, width: 0, height: 0, durationMs: 0, variants: [], copies: [{ url, width: 0, height: 0 }] }];
  });
}

function linkText(words: string, href: string, mention: boolean): string {
  const text = words.trim();
  if (!text) return '';
  if (mention) return text;
  let target = '';
  try {
    const url = new URL(href, `${MATTERS_ORIGIN}/`);
    if (url.protocol === 'https:' || url.protocol === 'http:') target = url.toString();
  } catch {
  }
  if (!target || /^(?:https?:\/\/|www\.)\S+$/i.test(text)) return text;
  return `${text} (${target}) `;
}

function htmlText($: CheerioAPI, body: Cheerio<Element>): string {
  body.find('script, style, noscript, audio, video, img').remove();
  body.find('iframe').each((_, el) => {
    const src = $(el).attr('src') ?? '';
    $(el).replaceWith(/^https:\/\//i.test(src) ? $('<p></p>').text(src) : '');
  });
  body.find('a[href]').each((_, el) => {
    const link = $(el);
    link.replaceWith($('<span></span>').text(linkText(link.text(), link.attr('href') ?? '', link.hasClass('mention'))));
  });
  body.find('br').replaceWith('\n');
  body.find('li').each((_, el) => {
    $(el).prepend('- ').append('\n');
  });
  body.find(BLOCKS).append('\n\n');
  return tidyPostText(body.text());
}

function bodyOf(html: string): { $: CheerioAPI; body: Cheerio<Element> } {
  const $ = load(`<body>${html}</body>`);
  return { $, body: $('body') };
}

function tagLine(node: Json): string {
  const tags = arr(node.tags).map((tag) => tidyPostText(str(obj(tag)?.content)).replace(/\s+/g, '_')).filter(Boolean);
  return [...new Set(tags)].map((tag) => `#${tag}`).join(' ');
}

export type MattersAnswer =
  | { kind: 'article'; node: Json }
  | { kind: 'missing' }
  | { kind: 'unknown'; why: string };

export function mattersAnswer(answer: unknown): MattersAnswer {
  const body = obj(answer);
  const data = obj(body?.data);
  const codes = arr(body?.errors).map((err) => str(obj(obj(err)?.extensions)?.code));
  const key = data && ('article' in data ? 'article' : 'node' in data ? 'node' : '');
  if (!data || !key) return { kind: 'unknown', why: codes.join(', ') || 'no data' };
  const node = obj(data[key]);
  if (!node) {
    const missing = data[key] === null && codes.every((code) => NOT_FOUND_CODES.has(code));
    return missing ? { kind: 'missing' } : { kind: 'unknown', why: codes.join(', ') || 'no article' };
  }
  if (str(node.state) !== 'active') return { kind: 'missing' };
  return str(node.shortHash) ? { kind: 'article', node } : { kind: 'unknown', why: 'no shortHash' };
}

export function mattersPost(node: Json): XPost | null {
  const shortHash = str(node.shortHash);
  const { $, body } = bodyOf(str(node.content));
  const media = photos($, body);
  const words = htmlText($, body) || tidyPostText(str(node.summary));
  const title = tidyPostText(str(node.title));
  if (!shortHash || (!title && !words && media.length === 0)) return null;
  const author = obj(node.author);
  const at = Date.parse(str(node.createdAt));
  return {
    id: shortHash,
    author: str(author?.userName),
    name: tidyPostText(str(author?.displayName)),
    createdAt: Number.isFinite(at) ? at : 0,
    text: [title, words, tagLine(node)].filter(Boolean).join('\n\n'),
    link: mattersArticleUrl(shortHash),
    image: media[0]?.image ?? '',
    replyCount: num(node.commentCount),
    likeCount: num(node.appreciationsReceivedTotal),
    inReplyTo: '',
    isRepost: false,
    media,
    quoteMedia: [],
    ...(isMattersPaywalled(node) ? { preview: true as const } : {}),
  };
}

export function isMattersPaywalled(node: Json): boolean {
  return str(obj(node.access)?.type) === 'paywall' && !str(node.content);
}

function commentText(html: string): string {
  const { $, body } = bodyOf(html);
  body.find('img').remove();
  body.find('a[href]').each((_, el) => {
    $(el).replaceWith($('<span></span>').text($(el).text()));
  });
  body.find('br').replaceWith('\n');
  body.find('p, div, li, blockquote').append('\n');
  const text = tidyPostText(body.text()).replace(/\n{2,}/g, '\n');
  return text.length > MAX_COMMENT_CHARS ? `${text.slice(0, MAX_COMMENT_CHARS)}…` : text;
}

function commentPost(entry: Json, postLink: string, op: string, inReplyTo: string, replyTo: string): XPost | null {
  const id = str(entry.id);
  const text = commentText(str(entry.content));
  if (!id || !text || str(entry.state) !== 'active') return null;
  const author = obj(entry.author);
  const name = [tidyPostText(str(author?.displayName)) || str(author?.userName), op && str(author?.userName) === op ? '(OP)' : '', replyTo ? `reply to ${replyTo}` : '']
    .filter(Boolean).join(' ');
  const at = Date.parse(str(entry.createdAt));
  return {
    id,
    author: '',
    name,
    createdAt: Number.isFinite(at) ? at : 0,
    text,
    link: postLink,
    image: '',
    replyCount: 0,
    likeCount: num(entry.upvotes),
    inReplyTo,
    isRepost: false,
    media: [],
    quoteMedia: [],
  };
}

export interface MattersCommentPage {
  comments: XPost[];
  after: string;
  read: boolean;
}

export function mattersCommentPage(answer: unknown, postLink: string, op: string): MattersCommentPage {
  const list = obj(obj(obj(obj(answer)?.data)?.article)?.comments);
  if (!list || !Array.isArray(list.edges)) return { comments: [], after: '', read: false };
  const comments = arr(list.edges).flatMap((edge): XPost[] => {
    const entry = obj(obj(edge)?.node);
    if (!entry) return [];
    const own = commentPost(entry, postLink, op, '', '');
    if (!own) return [];
    const writer = tidyPostText(str(obj(entry.author)?.displayName));
    const replies = arr(obj(entry.comments)?.edges).flatMap((replyEdge): XPost[] => {
      const reply = obj(obj(replyEdge)?.node);
      const to = tidyPostText(str(obj(obj(reply?.replyTo)?.author)?.displayName)) || writer;
      const post = reply ? commentPost(reply, postLink, op, own.id, to) : null;
      return post ? [post] : [];
    });
    return [own, ...replies];
  });
  const page = obj(list.pageInfo);
  return { comments, after: page?.hasNextPage === true ? str(page.endCursor) : '', read: true };
}
