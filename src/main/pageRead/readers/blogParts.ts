import type { CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';

const PICTURE_ATTRIBUTES = ['data-lazy-src', 'data-src', 'data-original', 'data-orig-src', 'src'] as const;
const HTTPS_TOO = /(?:^|\.)(?:bp\.blogspot\.com|googleusercontent\.com|wp\.com|files\.wordpress\.com)$/;
const DECORATION_HOSTS = /(?:^|\.)(?:s\.w\.org|gravatar\.com|pixel\.wp\.com|stats\.wp\.com|blogger\.com|blogblog\.com|feedburner\.com)$/;
const NOT_A_PHOTO = /\.(?:svg|gif)$/i;
const MIN_SIDE_PX = 80;
const DECORATION = '.emoji, .wp-smiley, .avatar';

function sideOf(value: string | undefined): number {
  const side = Number.parseInt(value ?? '', 10);
  return Number.isFinite(side) ? side : Number.POSITIVE_INFINITY;
}

export function pictureAddress(raw: string | undefined, page: string): string {
  const given = raw?.trim() ?? '';
  if (!given || given.startsWith('data:')) return '';
  let url: URL;
  try {
    url = new URL(given, page);
  } catch {
    return '';
  }
  if (url.protocol === 'http:' && (HTTPS_TOO.test(url.hostname) || url.hostname === new URL(page).hostname)) url.protocol = 'https:';
  if (url.protocol !== 'https:' || url.username || url.password) return '';
  if (DECORATION_HOSTS.test(url.hostname) || NOT_A_PHOTO.test(url.pathname)) return '';
  return url.toString();
}

export function bodyPictures($: CheerioAPI, body: Element, page: string, larger?: (img: Element) => string): string[] {
  const seen = new Set<string>();
  return $(body).find('img').toArray().flatMap((img) => {
    const picture = $(img);
    if (picture.is(DECORATION) || picture.closest(DECORATION).length > 0) return [];
    if (sideOf(picture.attr('width')) < MIN_SIDE_PX || sideOf(picture.attr('height')) < MIN_SIDE_PX) return [];
    const own = PICTURE_ATTRIBUTES.map((name) => pictureAddress(picture.attr(name), page)).find(Boolean) ?? '';
    const address = (larger && pictureAddress(larger(img), page)) || own;
    if (!address || seen.has(address)) return [];
    seen.add(address);
    return [address];
  });
}

type Node = Record<string, unknown>;

function typesOf(node: Node): string[] {
  const type = node['@type'];
  return (Array.isArray(type) ? type : [type]).filter((value): value is string => typeof value === 'string');
}

export function articleNode(nodes: readonly Node[]): Node | undefined {
  return nodes.find((node) => typesOf(node).some((type) => /Article$|Posting$/.test(type)));
}

export function authorOf(article: Node | undefined, nodes: readonly Node[]): string {
  const given = article?.author;
  const first = (Array.isArray(given) ? given[0] : given) as Node | string | undefined;
  if (typeof first === 'string') return first.trim();
  const named = typeof first?.name === 'string' ? first.name : nodes.find((node) => first?.['@id'] && node['@id'] === first['@id'])?.name;
  return typeof named === 'string' ? named.trim() : '';
}

export function dayOf(value: unknown): string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : '';
}

export function isForSubscribers(article: Node | undefined): boolean {
  const free = article?.isAccessibleForFree;
  return free === false || free === 'False' || free === 'false';
}
