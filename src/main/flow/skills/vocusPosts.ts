import { load, type CheerioAPI } from 'cheerio';
import type { VocusLink } from '../../../shared/linkSites/vocusLinks';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost } from './xPosts';
import { INVISIBLE, tidyPostText } from './postText';

const PHOTO_HOST = 'images.vocus.cc';
const PROXY_HOST = 'img.vocus.cc';
const NOT_ARTICLE = '.ad-slot-container, .why-see-ad-placeholder, .Poll__head, .Poll__anonymousIcon, .Poll__optionTextRadio, script, style, noscript, iframe, button, picture source';
const BLOCKS = 'p, div, h1, h2, h3, h4, h5, h6, ul, ol, table, tr, blockquote, pre, hr';
const MAX_COMMENT_CHARS = 300;

export function vocusArticle(html: string): Json | undefined {
  const $ = load(html);
  let data: unknown;
  try {
    data = JSON.parse($('script#__NEXT_DATA__').first().text());
  } catch {
    return undefined;
  }
  const article = obj(obj(obj(obj(data)?.props)?.pageProps)?.parsedArticle);
  return article && str(article._id) ? article : undefined;
}

export function vocusPhotoUrl(raw: string | undefined): string {
  const given = (raw ?? '').trim();
  let url: URL;
  try {
    url = new URL(given.startsWith('//') ? `https:${given}` : given);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
  if (url.hostname === PHOTO_HOST) return url.toString();
  if (url.hostname !== PROXY_HOST) return '';
  const at = given.indexOf('/plain/');
  const original = at < 0 ? '' : given.slice(at + '/plain/'.length);
  return original.startsWith(`https://${PHOTO_HOST}/`) ? vocusPhotoUrl(original) : '';
}

function photo(url: string, width = 0, height = 0): XMedia {
  return { kind: 'photo', image: url, width, height, durationMs: 0, variants: [], copies: [{ url, width, height }] };
}

function sizeOf(value: unknown): number {
  const size = typeof value === 'string' ? Number(value) : num(value);
  return Number.isInteger(size) && size > 0 ? size : 0;
}

function carouselPhotos(raw: string | undefined): XMedia[] {
  let list: unknown;
  try {
    list = JSON.parse(raw ?? '');
  } catch {
    return [];
  }
  return arr(list).flatMap((entry): XMedia[] => {
    const item = obj(entry);
    const file = str(item?.relPath);
    if (!/^[\w.-]{1,200}$/.test(file)) return [];
    return [photo(`https://${PHOTO_HOST}/${file}`, sizeOf(item?.width), sizeOf(item?.height))];
  });
}

function photos($: CheerioAPI): XMedia[] {
  const seen = new Set<string>();
  return $('img, .carousel-prerender').toArray().flatMap((el): XMedia[] => {
    const node = $(el);
    const found = node.is('img')
      ? [node.attr('src'), node.attr('data-src'), node.attr('data-original-src')].map(vocusPhotoUrl).filter(Boolean).slice(0, 1).map((url) => photo(url))
      : carouselPhotos(node.attr('data-images'));
    return found.filter((media) => !seen.has(media.image) && seen.add(media.image));
  });
}

function linkText(words: string, href: string): string {
  const text = words.replace(INVISIBLE, '').trim();
  let target = '';
  try {
    const url = new URL(href);
    if ((url.protocol === 'https:' || url.protocol === 'http:') && url.hostname) target = url.toString();
  } catch {
  }
  if (!text) return '';
  if (!target || /^(?:https?:\/\/|www\.)\S+$/i.test(text)) return text;
  return `${text} (${target}) `;
}

function articleText($: CheerioAPI): string {
  $(NOT_ARTICLE).remove();
  $('img, .carousel-prerender').remove();
  $('[data-url], [data-lexical-instagram]').each((_, el) => {
    const node = $(el);
    const address = linkText(node.attr('data-url') ?? node.attr('data-lexical-instagram') ?? '', '');
    node.replaceWith($('<p></p>').text(address));
  });
  $('a[href]').each((_, el) => {
    const link = $(el);
    link.replaceWith($('<span></span>').text(linkText(link.text(), link.attr('href') ?? '')));
  });
  $('br').replaceWith('\n');
  $('li').each((_, el) => {
    const item = $(el);
    const number = item.parent().is('ol') ? Number(item.attr('value')) : Number.NaN;
    item.prepend(Number.isInteger(number) && number > 0 ? `${number}. ` : '- ').append('\n');
  });
  $(BLOCKS).append('\n\n');
  return tidyPostText($.root().text());
}

function tagLine(article: Json): string {
  const tags = arr(article.tags).map((tag) => tidyPostText(str(obj(tag)?.title)).replace(/\s+/g, '_')).filter(Boolean);
  return [...new Set(tags)].map((tag) => `#${tag}`).join(' ');
}

function timeOf(...values: unknown[]): number {
  for (const value of values) {
    const at = Date.parse(str(value));
    if (Number.isFinite(at) && at > 0) return at;
  }
  return 0;
}

export function vocusPost(html: string, link: VocusLink): XPost | null {
  const article = vocusArticle(html);
  return article ? vocusPostOf(article, link) : null;
}

export function vocusPostOf(article: Json, link: VocusLink): XPost | null {
  const id = str(article._id).toLowerCase();
  const user = obj(article.user);
  const $ = load(str(article.content), null, false);
  const media = photos($);
  const shown = articleText($);
  const summary = tidyPostText(str(article.abstract));
  const words = article.isPay === true && summary.length > shown.length ? summary : shown;
  const title = tidyPostText(str(article.title));
  if (!title && !words && media.length === 0) return null;
  return {
    id,
    author: str(user?.username) || link.author,
    name: tidyPostText(str(user?.fullname)),
    createdAt: timeOf(article.lastPublishAt, article.createdAt),
    text: [title, words, tagLine(article)].filter(Boolean).join('\n\n'),
    link: `https://vocus.cc/article/${id}`,
    image: media[0]?.image ?? '',
    replyCount: num(article.commentCount),
    likeCount: num(article.likeCount),
    inReplyTo: '',
    isRepost: false,
    media,
    quoteMedia: [],
    ...(article.isPay === true ? { preview: true as const } : {}),
  };
}

function clip(text: string): string {
  const chars = Array.from(tidyPostText(text));
  return chars.length > MAX_COMMENT_CHARS ? `${chars.slice(0, MAX_COMMENT_CHARS).join('')}…` : chars.join('');
}

function commentPost(id: string, name: string, entry: Json, postLink: string, inReplyTo: string): XPost | null {
  const text = clip(str(entry.msg));
  if (!text) return null;
  return {
    id,
    author: '',
    name,
    createdAt: timeOf(entry.createdAt),
    text,
    link: postLink,
    image: '',
    replyCount: 0,
    likeCount: num(entry.likeCount),
    inReplyTo,
    isRepost: false,
    media: [],
    quoteMedia: [],
  };
}

export interface VocusCommentPage {
  comments: XPost[];
  onPage: number;
  total: number;
}

export function vocusCommentPage(answer: unknown, postLink: string, writerId: string): VocusCommentPage {
  const body = obj(answer);
  if (!body || !Array.isArray(body.comments)) return { comments: [], onPage: 0, total: 0 };
  const comments = arr(body.comments).flatMap((raw): XPost[] => {
    const entry = obj(raw);
    const id = str(entry?._id);
    if (!entry || !id || num(entry.status) !== 1) return [];
    const people = new Map<string, string>();
    for (const person of [...arr(entry.user), ...arr(entry.replyUser)]) {
      const who = obj(person);
      if (str(who?._id)) people.set(str(who?._id), tidyPostText(str(who?.fullname)) || str(who?.username));
    }
    const nameOf = (userId: string) => [people.get(userId) ?? '', userId && userId === writerId ? '(OP)' : ''].filter(Boolean).join(' ');
    const own = commentPost(id, nameOf(str(entry.userId)), entry, postLink, '');
    const replies = arr(entry.msgs).flatMap((rawReply): XPost[] => {
      const reply = obj(rawReply);
      const replyId = str(reply?._id);
      if (!reply || !replyId || num(reply.status) !== 1) return [];
      const answered = people.get(str(obj(arr(reply.mentionUserIds)[0])?._id)) ?? '';
      const name = [nameOf(str(reply.userId)), answered ? `reply to ${answered}` : ''].filter(Boolean).join(' ');
      const post = commentPost(replyId, name, reply, postLink, id);
      return post ? [post] : [];
    });
    return [...(own ? [own] : []), ...replies];
  });
  return { comments, onPage: arr(body.comments).length, total: num(body.allCommentCount) };
}
