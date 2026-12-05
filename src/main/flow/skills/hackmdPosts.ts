import { load, type CheerioAPI } from 'cheerio';
import { isHackmdHost, type HackmdLink } from '../../../shared/linkSites/hackmdLinks';
import { noteText } from './hackmdText';
import { num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost } from './xPosts';

const OWN_PICTURE_HOSTS = new Set(['uploads-public.hackmd.io', 'imgur-backup.hackmd.io', 'i.imgur.com']);

export function isHackmdUpload(url: string): boolean {
  try {
    const { protocol, hostname, pathname } = new URL(url);
    return protocol === 'https:' && hostname === 'hackmd.io' && /^\/_uploads\/[^/]+$/.test(pathname);
  } catch {
    return false;
  }
}

export function hackmdPictureUrl(raw: string): string {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    return OWN_PICTURE_HOSTS.has(url.hostname) || isHackmdUpload(url.toString()) ? url.toString() : '';
  } catch {
    return '';
  }
}

export function hackmdPhoto(url: string): XMedia {
  return { kind: 'photo', image: url, width: 0, height: 0, durationMs: 0, variants: [], copies: [{ url, width: 0, height: 0 }] };
}

function scriptValue(html: string, name: string): string {
  return new RegExp(`window\\.${name}\\s*=\\s*'([^'\\\\]*)'`).exec(html)?.[1] ?? '';
}

function publishProps(html: string): Json | undefined {
  const found = /window\.publishProps\s*=\s*JSON\.parse\(`([\s\S]*?)`\)/.exec(html);
  if (!found) return undefined;
  try {
    return obj(JSON.parse(found[1]));
  } catch {
    return undefined;
  }
}

function unescaped(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function pageTitle($: CheerioAPI): string {
  const title = $('title').first().text().trim();
  const site = $('meta[property="og:site_name"]').attr('content')?.trim();
  return site && title.endsWith(` - ${site}`) ? title.slice(0, -(site.length + 3)).trim() : title;
}

function opensWith(text: string, title: string): boolean {
  const first = text.split('\n', 1)[0]?.trim() ?? '';
  return first === title.trim();
}

export function hackmdAsksSignIn(html: string): boolean {
  const $ = load(html);
  return $('a[href]').toArray().some((anchor) => {
    try {
      const { hostname, pathname } = new URL($(anchor).attr('href') ?? '', 'https://hackmd.io/');
      return isHackmdHost(hostname) && pathname === '/login';
    } catch {
      return false;
    }
  });
}

export function hackmdNote(html: string, link: HackmdLink): XPost | null {
  const $ = load(html);
  const published = $('#publish-page').first();
  const view = $('#doc').first();
  const source = published.length > 0 ? published : view;
  if (source.length === 0) return null;
  const markdown = source.text();
  const props = publishProps(html);
  const hardBreaks = props ? props.hardBreaks !== false : view.attr('data-hard-breaks') !== 'false';
  const note = noteText(markdown, hardBreaks);
  const title = note.header.title || pageTitle($);
  const pictures = note.pictures.map(hackmdPictureUrl).filter(Boolean);
  if (!title && !note.text && pictures.length === 0) return null;
  const owner = obj(props?.ownerInfo);
  const tags = note.header.tags.map((tag) => `#${tag.replace(/\s+/g, '_')}`).join(' ');
  const words = title && !opensWith(note.text, title) ? [title, note.text] : [note.text];
  const media = pictures.map(hackmdPhoto);
  return {
    id: scriptValue(html, 'NOTE_ID') || link.id,
    author: unescaped(str(owner?.path)) || link.author,
    name: unescaped(str(owner?.name)),
    createdAt: num(props?.createTime),
    text: [...words, tags].filter(Boolean).join('\n\n'),
    link: link.url,
    image: media[0]?.image ?? '',
    replyCount: 0,
    likeCount: num(props?.likedCount),
    inReplyTo: '',
    isRepost: false,
    media,
    quoteMedia: [],
  };
}
