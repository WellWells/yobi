import { load, type CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import type { PixnetLink } from '../../../shared/linkSites/pixnetLinks';
import { decodeHtmlEntities } from '../../htmlEntities';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost } from './xPosts';
import { tidyPostText } from './postText';

const CONTAINER = '#article-content-inner';
const NOT_ARTICLE = '.author-profile, .tag-container-parent, script, style, noscript, iframe, ins';
const PHOTO_HOSTS = new Set(['pimg.1px.tw', 'pic.pimg.tw']);
const MISSING_HEADING = '404';
const MAX_COMMENT_CHARS = 300;

function plain(text: string): string {
  return tidyPostText(decodeHtmlEntities(text));
}

export function pixnetPhotoUrl(raw: string | undefined): string {
  const given = (raw ?? '').trim();
  try {
    const url = new URL(given.startsWith('//') ? `https:${given}` : given);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    return PHOTO_HOSTS.has(url.hostname) ? url.toString() : '';
  } catch {
    return '';
  }
}

function sizeOf(value: string | undefined): number {
  const size = Number(value);
  return Number.isInteger(size) && size > 0 ? size : 0;
}

function photos($: CheerioAPI, container: Element): XMedia[] {
  const seen = new Set<string>();
  return $(container).find('img').toArray().flatMap((img): XMedia[] => {
    const url = pixnetPhotoUrl($(img).attr('src') ?? $(img).attr('data-src'));
    if (!url || seen.has(url)) return [];
    seen.add(url);
    const width = sizeOf($(img).attr('width'));
    const height = sizeOf($(img).attr('height'));
    return [{ kind: 'photo', image: url, width, height, durationMs: 0, variants: [], copies: [{ url, width, height }] }];
  });
}

function linkText(words: string, href: string): string {
  const text = words.trim();
  let target = '';
  try {
    const url = new URL(href);
    if (url.protocol === 'https:' || url.protocol === 'http:') target = url.toString();
  } catch {
  }
  if (!text) return '';
  if (!target || /^(?:https?:\/\/|www\.)\S+$/i.test(text)) return text;
  return `${text} (${target}) `;
}

function articleText($: CheerioAPI, container: Element): string {
  const body = $(container).clone();
  body.find(NOT_ARTICLE).remove();
  body.find('img').remove();
  body.find('a[href]').each((_, el) => {
    const link = $(el);
    link.replaceWith($('<span></span>').text(linkText(link.text(), link.attr('href') ?? '')));
  });
  body.find('br').replaceWith('\n');
  body.find('li').each((_, el) => {
    $(el).prepend('- ').append('\n');
  });
  body.find('p, div, h1, h2, h3, h4, h5, h6, ul, ol, table, tr, blockquote, hr').append('\n\n');
  return plain(body.text());
}

function tagLine($: CheerioAPI): string {
  const tags = $('.tag-container-parent a[data-tag]').toArray()
    .map((el) => tidyPostText($(el).attr('data-tag') ?? '').replace(/\s+/g, '_'))
    .filter(Boolean);
  return [...new Set(tags)].map((tag) => `#${tag}`).join(' ');
}

function blogPosting($: CheerioAPI): Json | undefined {
  for (const el of $('script[type="application/ld+json"]').toArray()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse($(el).text());
    } catch {
      continue;
    }
    for (const node of [parsed, ...arr(obj(parsed)?.['@graph'])]) {
      const found = obj(node);
      if (found && /posting|article/i.test(str(found['@type']))) return found;
    }
  }
  return undefined;
}

function commentCount($: CheerioAPI): number {
  const html = $('p.author').first().html() ?? '';
  const found = /href="#comments"[^>]*>[^<]*<\/a>\s*\(\s*(\d+)\s*\)/.exec(html);
  return found ? Number(found[1]) : 0;
}

export function isPixnetMissingPage(html: string): boolean {
  const $ = load(html);
  return $(CONTAINER).length === 0 && $('h1').toArray().some((el) => $(el).text().trim() === MISSING_HEADING);
}

export function pixnetPost(html: string, link: PixnetLink): XPost | null {
  const $ = load(html);
  const container = $(CONTAINER).get(0);
  if (!container) return null;
  const posting = blogPosting($);
  const title = plain($('.article-head .title h2').first().text()) || plain(str(posting?.headline));
  const words = articleText($, container);
  const tags = tagLine($);
  const media = photos($, container);
  if (!title && !words && media.length === 0) return null;
  const at = Date.parse(str(posting?.datePublished));
  return {
    id: link.id,
    author: link.blog,
    name: plain($('.author-profile__name').first().text()),
    createdAt: Number.isFinite(at) ? at : 0,
    text: [title, words, tags].filter(Boolean).join('\n\n'),
    link: link.url,
    image: media[0]?.image ?? '',
    replyCount: commentCount($),
    likeCount: 0,
    inReplyTo: '',
    isRepost: false,
    media,
    quoteMedia: [],
  };
}

function commentText(html: string): string {
  const $ = load(`<body>${html.replace(/[ \t]*\r?\n[ \t]*/g, ' ')}</body>`);
  $('br').replaceWith('\n');
  const text = plain($('body').text());
  return text.length > MAX_COMMENT_CHARS ? `${text.slice(0, MAX_COMMENT_CHARS)}…` : text;
}

export function pixnetTime(value: unknown): number {
  const found = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?/.exec(str(value));
  const at = found ? Date.parse(`${found[1]}T${found[2]}:${found[3] ?? '00'}+08:00`) : Number.NaN;
  return Number.isFinite(at) ? at : 0;
}

interface Person {
  name: string;
  op: boolean;
}

function personOf(value: unknown): Person {
  const person = obj(value);
  return { name: str(person?.display_name).trim(), op: person?.is_author === true };
}

function commentPost(id: string, person: Person, entry: Json, postLink: string, inReplyTo: string, replyTo = ''): XPost | null {
  const text = commentText(str(entry.content));
  if (!text) return null;
  const name = [person.name, person.op ? '(OP)' : '', replyTo ? `reply to ${replyTo}` : ''].filter(Boolean).join(' ');
  return {
    id,
    author: '',
    name,
    createdAt: pixnetTime(entry.datetime),
    text,
    link: postLink,
    image: '',
    replyCount: 0,
    likeCount: 0,
    inReplyTo,
    isRepost: false,
    media: [],
    quoteMedia: [],
  };
}

export interface PixnetCommentPage {
  comments: XPost[];
  pageCount: number;
  total: number;
}

export function pixnetCommentPage(answer: unknown, postLink: string): PixnetCommentPage {
  const body = obj(answer);
  const meta = obj(body?.meta);
  if (!body || num(body.code) !== 0 || !Array.isArray(body.data)) return { comments: [], pageCount: 0, total: 0 };
  const comments = arr(body.data).flatMap((raw): XPost[] => {
    const entry = obj(raw);
    const id = str(entry?.id);
    if (!entry || !id || num(entry.visibility) !== 1) return [];
    const writer = personOf(entry.commenter);
    const own = commentPost(id, writer, entry, postLink, '');
    const replies = arr(entry.replies).flatMap((rawReply, index): XPost[] => {
      const reply = obj(rawReply);
      if (!reply || num(reply.visibility) !== 1) return [];
      const post = commentPost(`${id}-${index + 1}`, personOf(reply.replyer), reply, postLink, id, writer.name);
      return post ? [post] : [];
    });
    return [...(own ? [own] : []), ...replies];
  });
  return { comments, pageCount: num(meta?.pageCount), total: num(meta?.totalCount) };
}
