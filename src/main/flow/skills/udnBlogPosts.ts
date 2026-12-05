import { load, type CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import type { UdnBlogLink } from '../../../shared/linkSites/udnBlogLinks';
import { decodeHtmlEntities } from '../../htmlEntities';
import type { XMedia, XPost } from './xPosts';
import { tidyPostText } from './postText';

const CONTAINER = '#article_show_content';
const NOT_ARTICLE = 'script, style, noscript, iframe, ins';
const PHOTO_HOSTS = new Set(['g.udn.com.tw', 'g.udn.com']);
const PHOTO_PATH = /^\/upfiles\//;
const AVATAR_PATH = /\/S?_?PSN_MAIN\//;
const MAX_COMMENT_CHARS = 300;
const PAGER_LINK = /replyMethod\(\s*(\d+)\s*\)/;
const BLOG_LINK = /^https?:\/\/blog\.udn\.com\/([A-Za-z0-9][A-Za-z0-9_-]{0,39})\/?$/;

function tidy(text: string): string {
  return tidyPostText(decodeHtmlEntities(text));
}

export function udnPhotoUrl(raw: string | undefined): string {
  const given = (raw ?? '').trim();
  try {
    const url = new URL(given.startsWith('//') ? `https:${given}` : given);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || url.port) return '';
    if (!PHOTO_HOSTS.has(url.hostname) || !PHOTO_PATH.test(url.pathname) || AVATAR_PATH.test(url.pathname)) return '';
    url.protocol = 'https:';
    return url.toString();
  } catch {
    return '';
  }
}

function photos($: CheerioAPI, container: Element): XMedia[] {
  const seen = new Set<string>();
  return $(container).find('img').toArray().flatMap((img): XMedia[] => {
    const url = udnPhotoUrl($(img).attr('src'));
    if (!url || seen.has(url)) return [];
    seen.add(url);
    return [{ kind: 'photo', image: url, width: 0, height: 0, durationMs: 0, variants: [], copies: [{ url, width: 0, height: 0 }] }];
  });
}

function linkText(words: string, href: string): string {
  const text = words.trim();
  let target = '';
  try {
    const url = new URL(href, 'https://blog.udn.com/');
    if (url.protocol === 'https:' || url.protocol === 'http:') target = url.toString();
  } catch {
  }
  if (!text) return '';
  if (!target || /^(?:https?:\/\/|www\.)\S+$/i.test(text)) return text;
  return `${text} (${target}) `;
}

function shownText($: CheerioAPI, node: Element, drop: string, withLinks: boolean): string {
  const body = $(node).clone();
  body.find(drop).remove();
  body.find('img').remove();
  if (withLinks) {
    body.find('a[href]').each((_, el) => {
      const link = $(el);
      link.replaceWith($('<span></span>').text(linkText(link.text(), link.attr('href') ?? '')));
    });
  }
  body.find('br').replaceWith('\n');
  body.find('li').each((_, el) => {
    $(el).prepend('- ').append('\n');
  });
  body.find('p, div, h1, h2, h3, h4, h5, h6, ul, ol, table, tr, blockquote, hr').append('\n\n');
  return tidy(body.text());
}

function countIn($: CheerioAPI, selector: string): number {
  const box = $(selector).first().clone();
  box.children('span').remove();
  const digits = box.text().replace(/[^\d]/g, '');
  return digits ? Number(digits) : 0;
}

function timeIn($: CheerioAPI, box: Element | undefined): number {
  if (!box) return 0;
  const part = (name: string): string => $(box).find(`.${name}`).first().text().replace(/\D/g, '').padStart(2, '0');
  const [year, month, day, hour, minute] = ['yyyy', 'mm', 'dd', 'hh', 'ii'].map(part);
  const at = Date.parse(`${year}-${month}-${day}T${hour}:${minute}:00+08:00`);
  return year.length === 4 && Number.isFinite(at) ? at : 0;
}

export function isUdnMissingPage(html: string): boolean {
  const $ = load(html);
  return $(CONTAINER).length === 0 && $('#msg_txt').length > 0;
}

export function udnPost(html: string, link: UdnBlogLink): XPost | null {
  const $ = load(html);
  const container = $(CONTAINER).get(0);
  if (!container) return null;
  const title = tidy($('#article_show_body .article_topic').first().text());
  const words = shownText($, container, NOT_ARTICLE, true);
  const media = photos($, container);
  if (!title && !words && media.length === 0) return null;
  return {
    id: link.id,
    author: link.blog,
    name: tidy($('#profile_body a[href$="/detail"]').first().text()),
    createdAt: timeIn($, $('#article_show_body .article_datatime').get(0)),
    text: [title, words].filter(Boolean).join('\n\n'),
    link: link.url,
    image: media[0]?.image ?? '',
    replyCount: countIn($, '#article_show_body .article_count_comm'),
    likeCount: countIn($, '#article_show_body .article_count_like'),
    inReplyTo: '',
    isRepost: false,
    media,
    quoteMedia: [],
  };
}

function cut(text: string): string {
  return text.length > MAX_COMMENT_CHARS ? `${text.slice(0, MAX_COMMENT_CHARS)}…` : text;
}

function commentPost(id: string, author: string, name: string, createdAt: number, text: string, postLink: string, inReplyTo: string): XPost {
  return {
    id,
    author,
    name,
    createdAt,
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

function commentsOf($: CheerioAPI, entry: Element, postLink: string): XPost[] {
  const id = /^rep(\d+)$/.exec($(entry).attr('id') ?? '')?.[1];
  if (!id) return [];
  const author = BLOG_LINK.exec($(entry).find('.rp1 a[href]').first().attr('href') ?? '')?.[1] ?? '';
  const who = $(entry).children('.rp2').first().clone();
  who.children('span').remove();
  const name = tidy(who.text()).replace(/\s+/g, ' ') || author;
  const words = $(entry).children('.rp5').get(0);
  const text = words ? cut(shownText($, words, '[id^="sign_"], hr, script, style', false)) : '';
  if (!text) return [];
  const own = commentPost(id, author, name, timeIn($, $(entry).children('.rp4').get(0)), text, postLink, '');
  const answer = $(entry).children('.rp').get(0);
  if (!answer) return [own];
  const by = $(answer).find('.prt').get(0);
  const answerText = cut(shownText($, answer, '.prt, .icon, script, style', false));
  if (!answerText) return [own];
  const owner = tidy($(by).find('a').first().text());
  const answerName = [owner, '(OP)', `reply to ${name}`].filter(Boolean).join(' ');
  return [own, commentPost(`${id}-1`, '', answerName, timeIn($, by), answerText, postLink, id)];
}

export interface UdnCommentPage {
  comments: XPost[];
  pageCount: number;
}

export function udnCommentPage(html: string, postLink: string): UdnCommentPage {
  const $ = load(html);
  if ($('#response_body').length === 0) return { comments: [], pageCount: 0 };
  const comments = $('#response_body dt').toArray().flatMap((entry) => commentsOf($, entry, postLink));
  const pages = $('#response_foot a[href]').toArray().map((el) => Number(PAGER_LINK.exec($(el).attr('href') ?? '')?.[1] ?? -1));
  return { comments, pageCount: Math.max(0, ...pages) + 1 };
}
