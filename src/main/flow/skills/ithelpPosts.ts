import { load, type Cheerio, type CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import type { IthelpLink } from '../../../shared/linkSites/ithelpLinks';
import type { XMedia, XPost } from './xPosts';
import { tidyPostText } from './postText';

const SITE = 'https://ithelp.ithome.com.tw/';
const PICTURE_PATH = '/upload/images/';
const NOT_TEXT = 'script, style, noscript, iframe, img';
const MAX_ANSWER_CHARS = 800;
const MAX_COMMENT_CHARS = 300;
const CODE_MARK = '\uE000code';

export function ithelpPhotoUrl(raw: string | undefined): string {
  try {
    const url = new URL((raw ?? '').trim(), SITE);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    if (url.hostname !== 'ithelp.ithome.com.tw' || !url.pathname.startsWith(PICTURE_PATH)) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function linkText(words: string, href: string): string {
  const text = words.trim();
  let target = '';
  try {
    const url = new URL(href, SITE);
    if (url.protocol === 'https:' || url.protocol === 'http:') target = url.toString();
  } catch {
  }
  if (!text) return '';
  if (!target || /^(?:https?:\/\/|www\.)\S+$/i.test(text)) return text;
  return `${text} (${target}) `;
}

export function markdownText(html: string): string {
  const $ = load(`<body>${html}</body>`);
  const code: string[] = [];
  $('pre').each((_, el) => {
    code.push($(el).text().replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, ''));
    $(el).replaceWith(`<p>${CODE_MARK}${code.length - 1}\uE001</p>`);
  });
  const flat = load(`<body>${($('body').html() ?? '').replace(/[ \t]*\r?\n[ \t]*/g, ' ')}</body>`);
  const body = flat('body');
  body.find(NOT_TEXT).remove();
  body.find('a[href]').each((_, el) => {
    const link = flat(el);
    link.replaceWith(flat('<span></span>').text(linkText(link.text(), link.attr('href') ?? '')));
  });
  body.find('br').replaceWith('\n');
  body.find('li').prepend('- ').append('\n');
  body.find('td, th').append(' ');
  body.find('tr').append('\n');
  body.find('p, div, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, hr').append('\n\n');
  return tidyPostText(body.text()).replace(new RegExp(`${CODE_MARK}(\\d+)\\uE001`, 'g'), (_, index: string) => code[Number(index)] ?? '');
}

function memberOf(href: string | undefined): string {
  try {
    const url = new URL(href ?? '', SITE);
    return url.hostname === 'ithelp.ithome.com.tw' ? /^\/users\/(\d{1,12})(?:\/|$)/.exec(url.pathname)?.[1] ?? '' : '';
  } catch {
    return '';
  }
}

export function ithelpTime(value: string | undefined): number {
  const found = /(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2}))?/.exec(value ?? '');
  const at = found ? Date.parse(`${found[1]}T${found[2]}:${found[3] ?? '00'}+08:00`) : Number.NaN;
  return Number.isFinite(at) ? at : 0;
}

function count(text: string): number {
  const value = Number(text.replace(/[,\s]/g, ''));
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function openingPanel($: CheerioAPI): Cheerio<Element> {
  return $('.qa-panel').filter((_, el) => !$(el).is('.response, .ans')).first();
}

function pictures($: CheerioAPI, body: Cheerio<Element>): XMedia[] {
  const seen = new Set<string>();
  return body.find('img').toArray().flatMap((img): XMedia[] => {
    const url = ithelpPhotoUrl($(img).attr('data-src') ?? $(img).attr('src'));
    if (!url || seen.has(url)) return [];
    seen.add(url);
    return [{ kind: 'photo', image: url, width: 0, height: 0, durationMs: 0, variants: [], copies: [{ url, width: 0, height: 0 }] }];
  });
}

function tagLine($: CheerioAPI): string {
  const tags = $('.qa-header__tagGroup a.tag').toArray().map((el) => tidyPostText($(el).text()).replace(/\s+/g, '_')).filter(Boolean);
  return [...new Set(tags)].map((tag) => `#${tag}`).join(' ');
}

export function ithelpPost(html: string, link: IthelpLink): XPost | null {
  const $ = load(html);
  const panel = openingPanel($);
  const body = panel.find('.qa-markdown .markdown__style').first();
  if (panel.length === 0 || body.length === 0) return null;
  const title = tidyPostText($('h2.qa-header__title').first().text()).replace(/\s+/g, ' ');
  const series = tidyPostText($('h3.ir-article__topic').first().text()).replace(/\s+/g, ' ');
  const words = markdownText(body.html() ?? '');
  const media = pictures($, body);
  if (!title && !words && media.length === 0) return null;
  const writer = $('.qa-header__info-person, .ir-article-info__name').first();
  return {
    id: link.id,
    author: memberOf(writer.attr('href')),
    name: tidyPostText(writer.text()),
    createdAt: ithelpTime($('.qa-header__info-time').first().attr('title')),
    text: [title, series, words, tagLine($)].filter(Boolean).join('\n\n'),
    link: link.url,
    image: media[0]?.image ?? '',
    replyCount: $('.qa-panel.response, .qa-panel.ans').length + $('.comment__list').length,
    likeCount: count(panel.find('.likeGroup__num').first().text()),
    inReplyTo: '',
    isRepost: false,
    media,
    quoteMedia: [],
  };
}

function cut(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function reply(id: string, name: string, at: string | undefined, text: string, postLink: string, inReplyTo: string): XPost {
  return {
    id,
    author: '',
    name,
    createdAt: ithelpTime(at),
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

function nameOf(person: Cheerio<Element>, op: string): string {
  const name = tidyPostText(person.text());
  return op && memberOf(person.attr('href')) === op ? `${name} (OP)` : name;
}

function panelComments($: CheerioAPI, panel: Cheerio<Element>, parent: { id: string; name: string }, postLink: string, op: string): XPost[] {
  return panel.find('.comment__list').toArray().flatMap((el): XPost[] => {
    const item = $(el);
    const id = item.prev('a[name^="comment-"]').attr('name') ?? '';
    const text = cut(markdownText(item.find('.comment__content').first().html() ?? ''), MAX_COMMENT_CHARS);
    if (!id || !text) return [];
    const writer = nameOf(item.find('.comment__person').first(), op);
    const above = parent.name.replace(/ \(OP\)$/, '');
    const name = writer.replace(/ \(OP\)$/, '') === above ? writer : `${writer} reply to ${above}`;
    return [reply(id, name, item.find('.comment__time').first().attr('title'), text, postLink, parent.id)];
  });
}

export function ithelpReplies(html: string, focal: Pick<XPost, 'id' | 'name' | 'author' | 'link'>): XPost[] {
  const $ = load(html);
  const op = focal.author;
  const opening = panelComments($, openingPanel($), focal, focal.link, op);
  const answers = $('.qa-panel.response, .qa-panel.ans').toArray().flatMap((el): XPost[] => {
    const panel = $(el);
    const id = panel.find('a[name^="response-"], a[name^="answer-"]').first().attr('name') ?? '';
    const text = cut(markdownText(panel.find('.markdown__style').not('.comment__content').first().html() ?? ''), MAX_ANSWER_CHARS);
    if (!id || !text) return [];
    const name = nameOf(panel.find('.response-header__person, .ans-header__person').first(), op);
    const own = reply(id, name, panel.find('.ans-header__time').first().attr('title'), text, focal.link, focal.id);
    return [own, ...panelComments($, panel, own, focal.link, op)];
  });
  return [...opening, ...answers];
}
