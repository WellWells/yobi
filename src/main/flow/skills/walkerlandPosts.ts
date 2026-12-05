import { load, type CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import type { WalkerLandLink } from '../../../shared/linkSites/walkerlandLinks';
import { decodeHtmlEntities } from '../../htmlEntities';
import { arr, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost } from './xPosts';
import { tidyPostText } from './postText';

const CONTAINER = 'article .edit-block';
const NOT_ARTICLE = '.adGeek-ad, .author-profile, script, style, noscript, iframe, ins';
const PHOTO_HOSTS = new Set(['cdn.walkerland.com.tw', 'media.walkerland.com.tw']);
const NOT_PHOTO = /\/upload\/head\/|\.gif$/i;
const MISSING_HEADING = '404';

function tidy(text: string): string {
  return tidyPostText(decodeHtmlEntities(text));
}

export function walkerlandPhotoUrl(raw: string | undefined): string {
  const given = (raw ?? '').trim();
  try {
    const url = new URL(given.startsWith('//') ? `https:${given}` : given);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    if (!PHOTO_HOSTS.has(url.hostname) || NOT_PHOTO.test(url.pathname)) return '';
    return url.toString();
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
  const body = $(container).clone();
  body.find(NOT_ARTICLE).remove();
  return body.find('img').toArray().flatMap((img): XMedia[] => {
    const url = walkerlandPhotoUrl($(img).attr('src'));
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
  body.find('p, div, h1, h2, h3, h4, h5, h6, ul, ol, table, tr, blockquote, hr, figure').append('\n\n');
  return tidy(body.text());
}

function tagLine($: CheerioAPI): string {
  const tags = $('.keyword-block a').toArray()
    .map((el) => tidy($(el).text()).replace(/\s+/g, '_'))
    .filter(Boolean);
  return [...new Set(tags)].map((tag) => `#${tag}`).join(' ');
}

function articleNode($: CheerioAPI): Json | undefined {
  for (const el of $('script[type="application/ld+json"]').toArray()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse($(el).text());
    } catch {
      continue;
    }
    for (const node of [parsed, ...arr(parsed), ...arr(obj(parsed)?.['@graph'])]) {
      const found = obj(node);
      if (found && /posting|article/i.test(str(found['@type']))) return found;
    }
  }
  return undefined;
}

export function isWalkerLandMissingPage(html: string): boolean {
  const $ = load(html);
  return $(CONTAINER).length === 0 && $('h1').toArray().some((el) => $(el).text().trim() === MISSING_HEADING);
}

export function walkerlandPost(html: string, link: WalkerLandLink): XPost | null {
  const $ = load(html);
  const container = $(CONTAINER).get(0);
  if (!container) return null;
  const node = articleNode($);
  const title = tidy($('.headline h1').first().text()) || tidy(str(node?.headline));
  const words = articleText($, container);
  const media = photos($, container);
  if (!title && !words && media.length === 0) return null;
  const at = Date.parse(str(node?.datePublished));
  const writer = tidy(str(obj(node?.author)?.name)) || tidy($('.article-profile-block .content p').first().text());
  return {
    id: link.id,
    author: '',
    name: writer,
    createdAt: Number.isFinite(at) ? at : 0,
    text: [title, words, tagLine($)].filter(Boolean).join('\n\n'),
    link: link.url,
    image: media[0]?.image ?? '',
    replyCount: 0,
    likeCount: 0,
    inReplyTo: '',
    isRepost: false,
    media,
    quoteMedia: [],
  };
}
