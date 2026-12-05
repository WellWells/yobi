import { load, type CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import type { GamerHomeLink } from '../../../shared/linkSites/gamerHomeLinks';
import type { XMedia, XPost } from './xPosts';
import { tidyPostText } from './postText';

const CONTENT = '#article_content';
const PHOTO_HOST = 'truth.bahamut.com.tw';
const NOT_ARTICLE = 'script, style, noscript, iframe, .videoWrapper';
const MEMBER_HOST = 'user.gamer.com.tw';
const STICKER = /https?:\/\/im\.bahamut\.com\.tw\/sticker\/\S+/g;
const MAX_COMMENT_CHARS = 300;

export function gamerHomePhotoUrl(raw: string | undefined): string {
  const given = (raw ?? '').trim();
  try {
    const url = new URL(given.startsWith('//') ? `https:${given}` : given);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hostname !== PHOTO_HOST) return '';
    url.searchParams.delete('w');
    return url.toString();
  } catch {
    return '';
  }
}

function photos($: CheerioAPI): XMedia[] {
  const seen = new Set<string>();
  const found = [
    ...$('#div_illustration a[data-src]').toArray().map((el) => $(el).attr('data-src')),
    ...$(`${CONTENT} img`).toArray().map((el) => $(el).attr('data-src') ?? $(el).attr('src')),
  ];
  return found.flatMap((raw): XMedia[] => {
    const url = gamerHomePhotoUrl(raw);
    if (!url || seen.has(url)) return [];
    seen.add(url);
    return [{ kind: 'photo', image: url, width: 0, height: 0, durationMs: 0, variants: [], copies: [{ url, width: 0, height: 0 }] }];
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

function shownText(html: string): string {
  const $ = load(`<body>${html.replace(/[ \t]*\r?\n[ \t]*/g, ' ')}</body>`);
  const body = $('body');
  body.find(NOT_ARTICLE).remove();
  body.find('img').remove();
  body.find('a[href]').each((_, el) => {
    const link = $(el);
    link.replaceWith($('<span></span>').text(linkText(link.text(), link.attr('href') ?? '')));
  });
  body.find('br').replaceWith('\n');
  body.find('li').prepend('- ');
  body.find('div, p, li, h1, h2, h3, h4, h5, h6, tr, blockquote').append('\n');
  body.find('hr, table, ul, ol').append('\n\n');
  return tidyPostText(body.text());
}

function tagLine($: CheerioAPI): string {
  const tags = $('.tags-container a.tag-item').toArray()
    .map((el) => tidyPostText($(el).text()).replace(/^#+/, '').replace(/\s+/g, '_'))
    .filter(Boolean);
  return [...new Set(tags)].map((tag) => `#${tag}`).join(' ');
}

export function gamerHomeTime(value: string | undefined): number {
  const found = /(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?/.exec(value ?? '');
  const at = found ? Date.parse(`${found[1]}T${found[2]}:${found[3] ?? '00'}+08:00`) : Number.NaN;
  return Number.isFinite(at) ? at : 0;
}

function memberOf(href: string | undefined): string {
  try {
    const url = new URL(href ?? '', 'https://home.gamer.com.tw/');
    const id = /^\/([A-Za-z0-9_]{2,20})\/?$/.exec(url.pathname)?.[1] ?? '';
    return url.hostname === 'home.gamer.com.tw' ? id : '';
  } catch {
    return '';
  }
}

function count(text: string): number {
  const value = Number(text.replace(/[,\s]/g, ''));
  return Number.isInteger(value) && value > 0 ? value : 0;
}

export function gamerHomeNotice(html: string): 'missing' | 'restricted' | null {
  const $ = load(html);
  if ($(CONTENT).length > 0) return null;
  const card = $('.wrapper-prompt .card');
  if (card.length === 0) return null;
  const toMembers = card.find('a[href]').toArray().some((el) => {
    try {
      return new URL($(el).attr('href') ?? '', 'https://home.gamer.com.tw/').hostname === MEMBER_HOST;
    } catch {
      return false;
    }
  });
  return toMembers ? 'restricted' : 'missing';
}

export function gamerHomePost(html: string, link: GamerHomeLink): XPost | null {
  const $ = load(html);
  const content = $(CONTENT).get(0) as Element | undefined;
  if (!content) return null;
  const title = tidyPostText($('h1.article-title').first().text());
  const words = shownText($(content).html() ?? '');
  const tags = tagLine($);
  const media = photos($);
  if (!title && !words && media.length === 0) return null;
  const intro = $('.article-intro').first();
  const creator = intro.find('a[href]').first();
  const when = intro.find('.caption-text').toArray().map((el) => $(el).text()).find((text) => gamerHomeTime(text) > 0);
  return {
    id: link.id,
    author: memberOf(creator.attr('href')),
    name: tidyPostText(creator.text()),
    createdAt: gamerHomeTime(when),
    text: [title, words, tags].filter(Boolean).join('\n\n'),
    link: link.url,
    image: media[0]?.image ?? '',
    replyCount: count($('#commentCount').first().text()),
    likeCount: count($('#showGPer').first().text()),
    inReplyTo: '',
    isRepost: false,
    media,
    quoteMedia: [],
  };
}

function commentText(html: string): string {
  const text = shownText(html).replace(STICKER, '').replace(/[ \t]{2,}/g, ' ').trim();
  return text.length > MAX_COMMENT_CHARS ? `${text.slice(0, MAX_COMMENT_CHARS)}…` : text;
}

interface Row {
  id: string;
  member: string;
  post: XPost;
}

function rowOf($: CheerioAPI, el: Element, postLink: string, op: string): Row | null {
  const row = $(el);
  let data: { id?: unknown; userid?: unknown } = {};
  try {
    data = JSON.parse(row.attr('data-comment-data') ?? '{}') as typeof data;
  } catch {
  }
  const id = typeof data.id === 'number' || typeof data.id === 'string' ? String(data.id) : '';
  const text = commentText(row.find('article.dynamic-reply__article').first().html() ?? '');
  if (!id || !text) return null;
  const member = typeof data.userid === 'string' ? data.userid : '';
  const name = tidyPostText(row.find('.dynamic-reply-user').first().text()) || member;
  return {
    id,
    member,
    post: {
      id,
      author: member,
      name: member && member === op ? `${name} (OP)` : name,
      createdAt: gamerHomeTime(row.find('.dynamic-reply-time').first().attr('data-w-ctime')),
      text,
      link: postLink,
      image: '',
      replyCount: 0,
      likeCount: 0,
      inReplyTo: '',
      isRepost: false,
      media: [],
      quoteMedia: [],
    },
  };
}

export function gamerHomeComments(html: string, postLink: string, op: string): XPost[] {
  const $ = load(html);
  const top = $('.dynamic-reply__container > .dynamic-reply__row').toArray().filter((el) => !$(el).attr('data-parent'));
  return top.flatMap((el): XPost[] => {
    const comment = rowOf($, el, postLink, op);
    if (!comment) return [];
    const replies = $(el).find('.dynamic-reply__row[data-parent]').toArray().flatMap((child): XPost[] => {
      const reply = rowOf($, child, postLink, op);
      if (!reply) return [];
      const own = reply.member !== '' && reply.member === comment.member;
      const name = own ? reply.post.name : `${reply.post.name} reply to ${comment.post.name.replace(/ \(OP\)$/, '')}`;
      return [{ ...reply.post, inReplyTo: comment.id, name }];
    });
    return [comment.post, ...replies];
  });
}
