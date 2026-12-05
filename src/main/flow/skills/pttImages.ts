import type { PhotoCopy } from '../../../shared/xMedia';
import { TELEGRAM_ALBUM_MAX } from '../../../shared/ytdl';

export interface PttImage {
  source: string;
  url: string;
  copies?: PhotoCopy[];
}

const IMGUR_HOSTS = new Set(['imgur.com', 'i.imgur.com', 'm.imgur.com', 'www.imgur.com']);
const IMGUR_PATH = /^\/([A-Za-z0-9]{7}|[A-Za-z0-9]{5})(?:\.(jpe?g|png|gif|gifv|mp4|webp))?$/i;
const IMGUR_SIZES: ReadonlyArray<readonly [suffix: string, width: number]> = [['', 2_560], ['h', 1_024], ['l', 640], ['m', 320]];

const LINK_RE = /https?:\/\/[^\s<>"'）]+/g;
const QUOTE_MARKS = /^(?::(?: |$))+/;

export function quotedLine(line: string): { depth: number; words: string } {
  const marks = QUOTE_MARKS.exec(line)?.[0] ?? '';
  return { depth: marks.split(':').length - 1, words: line.slice(marks.length) };
}

export function tidy(text: string): string {
  return text
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\n+$/g, '');
}

function imgurImage(source: string, path: string): PttImage | null {
  const found = IMGUR_PATH.exec(path);
  if (!found) return null;
  if (found[2] && !/^(?:jpe?g|png)$/i.test(found[2])) return null;
  const copies = IMGUR_SIZES.map(([suffix, width]) => ({ url: `https://i.imgur.com/${found[1]}${suffix}.jpg`, width, height: 0 }));
  return { source, url: copies[0].url, copies };
}

function twimgImage(source: string, url: URL): PttImage | null {
  const found = /^\/media\/([A-Za-z0-9_-]+)(?:\.(jpe?g|png))?$/i.exec(url.pathname);
  const format = (found?.[2] ?? url.searchParams.get('format') ?? '').toLowerCase().replace('jpeg', 'jpg');
  if (!found || (format !== 'jpg' && format !== 'png')) return null;
  return { source, url: `https://pbs.twimg.com/media/${found[1]}.${format}` };
}

export function pttImage(source: string): PttImage | null {
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    return null;
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (IMGUR_HOSTS.has(host)) return imgurImage(source, url.pathname);
  if (url.protocol !== 'https:') return null;
  if (host === 'pbs.twimg.com') return twimgImage(source, url);
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.startsWith('[')) return null;
  return /\.(?:jpe?g|png)$/i.test(url.pathname) ? { source, url: url.href } : null;
}

export function imagesIn(text: string): PttImage[] {
  const out: PttImage[] = [];
  const seen = new Set<string>();
  const ownLines = text.split('\n').filter((line) => quotedLine(line).depth === 0);
  for (const [source] of ownLines.join('\n').matchAll(LINK_RE)) {
    const image = pttImage(source);
    if (!image || seen.has(image.url)) continue;
    seen.add(image.url);
    out.push(image);
    if (out.length === TELEGRAM_ALBUM_MAX) break;
  }
  return out;
}

export function withoutImageLinks(text: string, images: readonly PttImage[]): string {
  if (images.length === 0) return text;
  const kept: string[] = [];
  for (const line of text.split('\n')) {
    let out = line;
    for (const image of images) out = out.split(image.source).join('');
    if (line.trim() && !out.trim()) continue;
    kept.push(out);
  }
  return tidy(kept.join('\n'));
}
