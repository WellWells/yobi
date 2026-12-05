import { load } from 'cheerio';
import type { PhotoCopy } from '../../../shared/xMedia';
import { doubanPostNumber, parseDoubanUrl, type DoubanLink } from '../../../shared/linkSites/doubanLinks';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost } from './xPosts';

export function isDoubanMediaHost(host: string): boolean {
  return /^(?:[a-z0-9-]+\.)+doubanio\.com$/i.test(host);
}

export function doubanMediaUrl(value: unknown): string {
  const raw = str(value).trim();
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    return isDoubanMediaHost(url.hostname) ? raw : '';
  } catch {
    return '';
  }
}

export function doubanTime(value: unknown): number {
  const found = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(str(value));
  const at = found ? Date.parse(`${found[1]}T${found[2]}+08:00`) : Number.NaN;
  return Number.isFinite(at) ? at : 0;
}

export function doubanStars(rating: unknown): string {
  const given = obj(rating);
  const max = num(given?.max);
  const stars = max > 0 ? Math.round(num(given?.value) / max * 5) : 0;
  return stars > 0 && stars <= 5 ? '★'.repeat(stars) + '☆'.repeat(5 - stars) : '';
}

function linkTarget(href: string): string {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return '';
  }
  if (url.hostname === 'www.douban.com' && url.pathname === '/link2/') {
    try {
      url = new URL(url.searchParams.get('url') ?? '');
    } catch {
      return '';
    }
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
  if (/(?:^|\.)douban\.com$/.test(url.hostname)) {
    url.searchParams.delete('_i');
    url.searchParams.delete('_spm_id');
  }
  return url.toString();
}

const NAME_LINK = /^https?:\/\/www\.douban\.com\/(?:people|gallery|search|group\/search)(?:\/|\?|$)/;

function linkText(words: string, href: string): string {
  const target = linkTarget(href);
  if (!target || NAME_LINK.test(target)) return words;
  if (!words.trim() || /^(?:https?:\/\/|www\.)\S+$/i.test(words.trim())) return `${target} `;
  return `${words} (${target}) `;
}

export function doubanText(html: string, about = ''): string {
  const $ = load(html, null, false);
  $('img, script, style').remove();
  $('div.subject-container').each((_, el) => {
    const card = $(el);
    const target = linkTarget(card.find('a[href]').first().attr('href') ?? '');
    const title = tidy(`${card.find('.title-text').first().text()}${card.find('.title-tail').first().text()}`);
    const shown = about && target === linkTarget(about) ? '' : [title, target && title ? `(${target})` : target].filter(Boolean).join(' ');
    card.replaceWith($('<span></span>').text(shown ? `\n\n${shown}\n\n` : ''));
  });
  $('a[href]').each((_, el) => {
    const link = $(el);
    link.replaceWith($('<span></span>').text(linkText(link.text(), link.attr('href') ?? '')));
  });
  $('br').replaceWith('\n');
  $('li').each((_, el) => {
    $(el).prepend('- ').append('\n');
  });
  $('p, h1, h2, h3, h4, h5, h6, ul, ol, hr, div.image-caption, div.image-container').append('\n\n');
  $('blockquote').each((_, el) => {
    const lines = tidy($(el).text()).split('\n');
    $(el).replaceWith($('<span></span>').text(`\n\n${lines.map((line) => `> ${line}`).join('\n')}\n\n`));
  });
  return tidy($.root().text());
}

const INVISIBLE = new RegExp('[\\u200b\\u200e\\u200f\\u202a-\\u202e\\ufeff]', 'g');

function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(INVISIBLE, '')
    .replace(/ {2,}/g, ' ')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function pictureMedia(image: Json): XMedia | null {
  const copies: PhotoCopy[] = [];
  const addresses: string[] = [];
  const animated = image.is_animated === true;
  for (const size of animated ? ['normal'] : ['large', 'normal']) {
    const copy = obj(image[size]);
    const url = doubanMediaUrl(copy?.url);
    if (!url || addresses.includes(url)) continue;
    addresses.push(url);
    copies.push({ url, width: num(copy?.width), height: num(copy?.height) });
  }
  const still = addresses[0] ?? '';
  const size = copies[0];
  const base = { image: still, width: size?.width ?? 0, height: size?.height ?? 0, durationMs: 0, ...(size ? { copies: copies.every((c) => c.width > 0) ? copies : [size] } : {}) };
  const clip = animated ? obj(image.video) : undefined;
  const clipUrl = doubanMediaUrl(clip?.url);
  if (clipUrl) {
    const width = num(clip?.width);
    const height = num(clip?.height);
    return { ...base, kind: 'gif', width, height, variants: [{ url: clipUrl, bitrate: 0, width, height }] };
  }
  return still ? { ...base, kind: 'photo', variants: [] } : null;
}

function pictures(list: unknown): XMedia[] {
  const seen = new Set<string>();
  return arr(list).flatMap((raw): XMedia[] => {
    const entry = obj(raw);
    const media = entry ? pictureMedia(obj(entry.image) ?? entry) : null;
    const key = media ? media.image || media.variants[0]?.url || '' : '';
    if (!media || seen.has(key)) return [];
    seen.add(key);
    return [media];
  });
}

function quoteBlock(name: string, text: string): string {
  return `${name ? `${name}: ` : ''}${text}`.split('\n').map((line) => `> ${line}`).join('\n');
}

function reviewedLine(post: Json): string {
  const subject = obj(post.subject);
  const title = tidy(str(subject?.title));
  const year = str(subject?.year);
  return [title, title && /^\d{4}$/.test(year) ? `(${year})` : '', doubanStars(post.rating)].filter(Boolean).join(' ');
}

interface Shared {
  text: string;
  media: XMedia[];
}

function cardShared(status: Json): Shared | null {
  const card = obj(status.card);
  if (!card) return null;
  const title = tidy(str(card.title));
  const link = linkTarget(str(card.url));
  if (str(card.type) === 'topic') {
    const words = [title, tidy(str(card.subtitle))].filter(Boolean).join('\n');
    const text = [words ? quoteBlock(str(card.owner_name).trim(), words) : '', link].filter(Boolean).join('\n\n');
    return { text, media: pictures(obj(card.images_block)?.images) };
  }
  const about = [str(status.activity).trim(), title, doubanStars(status.rating)].filter(Boolean).join(' ');
  return { text: [about, link].filter(Boolean).join('\n'), media: [] };
}

function resharedStatus(status: Json): Shared | null {
  const original = obj(status.reshared_status);
  if (!original) return null;
  const words = [tidy(str(original.text)), cardShared(original)?.text ?? ''].filter(Boolean).join('\n\n');
  return { text: words ? quoteBlock(str(obj(original.author)?.name).trim(), words) : '', media: pictures(original.images) };
}

export function doubanSharedTopic(status: Json): string {
  const card = obj(status.card);
  if (str(status.type) !== 'status' || str(status.text).trim() || str(card?.type) !== 'topic') return '';
  const id = str(card?.id);
  return /^\d{1,15}$/.test(id) ? id : '';
}

function writer(post: Json): { author: string; name: string } {
  const person = obj(post.author) ?? obj(post.user);
  const uid = str(person?.uid).trim();
  return { author: /^\d+$/.test(uid) ? '' : uid, name: str(person?.name).trim() };
}

function ownLink(post: Json, link: DoubanLink): string {
  const own = parseDoubanUrl(str(post.url));
  return own?.id === link.id ? own.url : link.url;
}

function counted(post: Json, ...fields: string[]): number {
  return Math.max(0, ...fields.map((field) => num(post[field])));
}

export function isDoubanPost(answer: Json, link: DoubanLink): boolean {
  return str(answer.type) === link.kind && String(answer.id ?? '') === doubanPostNumber(link);
}

export function doubanPost(post: Json, link: DoubanLink): XPost {
  const isStatus = link.kind === 'status';
  const shared = isStatus ? resharedStatus(post) ?? cardShared(post) : null;
  const media = pictures(isStatus ? post.images : post.photos);
  const quoteMedia = shared?.media ?? [];
  const parts = isStatus
    ? [tidy(str(post.text)), shared?.text ?? '']
    : [tidy(str(post.title)), link.kind === 'review' ? reviewedLine(post) : '', doubanText(str(post.content), str(obj(post.subject)?.url))];
  return {
    id: link.id,
    ...writer(post),
    createdAt: doubanTime(post.create_time),
    text: parts.filter(Boolean).join('\n\n'),
    link: ownLink(post, link),
    image: (media[0] ?? quoteMedia[0])?.image ?? '',
    replyCount: num(post.comments_count),
    likeCount: counted(post, 'useful_count', 'likers_count', 'like_count', 'reactions_count'),
    inReplyTo: '',
    isRepost: isStatus && obj(post.reshared_status) !== undefined,
    media,
    quoteMedia,
  };
}
