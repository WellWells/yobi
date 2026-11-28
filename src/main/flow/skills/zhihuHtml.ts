import { load } from 'cheerio';
import { str } from './jsonPick';

/*
 * The HTML of a Zhihu answer, article, pin or comment as plain text and the pictures in it. A
 * picture comes twice in an answer (once inside `noscript`, once lazy) and once in an article; a
 * formula is a picture whose `alt` is its TeX; outside links go through `link.zhihu.com`.
 */

/** A picture as the page names it, whatever size that is (`zhihuPhoto` makes the sizes of it). */
export interface ZhihuImage {
  url: string;
  /** The original's size; 0 where the page names none. */
  width: number;
  height: number;
  /** What makes two addresses the same picture. */
  key: string;
}

export interface ZhihuHtml {
  text: string;
  images: ZhihuImage[];
}

/** Where Zhihu's pictures live. */
export function isZhihuImageHost(host: string): boolean {
  return /(?:^|\.)zhimg\.com$/i.test(host);
}

/** An https address on a host `allowed` takes (an old `http:` one becomes https); "" for anything else. */
export function httpsUrlOn(value: unknown, allowed: (host: string) => boolean): string {
  const raw = str(value).trim().replace(/^\/\//, 'https://').replace(/^http:\/\//i, 'https://');
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    return allowed(url.hostname) ? url.toString() : '';
  } catch {
    return '';
  }
}

export function zhihuImageUrl(value: unknown): string {
  return httpsUrlOn(value, isZhihuImageHost);
}

/** The picture an address names, whatever its size, host and signature. */
export function imageKey(url: string): string {
  return /v2-[0-9a-f]{32}/.exec(url)?.[0] ?? url.split('?')[0];
}

const SIZED_PATH = /(\/v2-[0-9a-f]{32})(?:_[0-9a-z]+)?(\.\w+)$/;

/**
 * A picture's address at another size: the part after its hash names one (`_720w`, `_1440w`, `_r`
 * the original; never scaled up), and `.jpg` for a GIF is its still. "" when the address names its
 * picture otherwise.
 */
export function sizedZhihuImage(url: string, size: '720w' | '1440w' | 'r', still = false): string {
  const [address, query] = url.split('?');
  if (!SIZED_PATH.test(address)) return '';
  const sized = address.replace(SIZED_PATH, (_whole, hash: string, ext: string) => `${hash}_${size}${still && isGifAddress(url) ? '.jpg' : ext}`);
  return query ? `${sized}?${query}` : sized;
}

export function isGifAddress(url: string): boolean {
  return /\.gif$/i.test(url.split('?')[0]);
}

/** A link's own web address: what `link.zhihu.com/?target=` wraps; "" for anything but http(s). */
export function unwrapZhihuLink(href: string): string {
  const raw = href.trim().replace(/^\/\//, 'https://');
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    const target = url.hostname.toLowerCase() === 'link.zhihu.com' ? url.searchParams.get('target') : null;
    return target && /^https?:\/\//i.test(target) ? target : raw;
  } catch {
    return '';
  }
}

interface HtmlNode {
  type: string;
  data?: string;
  name?: string;
  attribs?: Record<string, string>;
  children?: HtmlNode[];
}

/** Links Zhihu adds to the words themselves: a mentioned person, a topic, a search for the word. */
function isWordLink(href: string): boolean {
  try {
    const url = new URL(href);
    const host = url.hostname.toLowerCase();
    if (host === 'zhida.zhihu.com') return true;
    return (host === 'www.zhihu.com' || host === 'zhihu.com') && /^\/(?:people|org|topic|search)\b/.test(url.pathname);
  } catch {
    return true;
  }
}

/** Whether a link's words are only its address, whole or cut short by the page. */
function isAddress(words: string, href: string): boolean {
  const bare = (value: string): string => value.replace(/^https?:\/\//i, '').replace(/[/…]+$/, '');
  const shown = bare(words);
  return shown === '' || bare(href).startsWith(shown) || decoded(bare(href)).startsWith(shown);
}

function decoded(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

const num = (value: string | undefined): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};

/** The picture an `<img>` of a body is; null for a formula and for anything not Zhihu's. */
function imageOf(attribs: Record<string, string>): ZhihuImage | null {
  if (attribs.eeimg !== undefined) return null;
  const shown = zhihuImageUrl(attribs['data-actualsrc']) || zhihuImageUrl(attribs.src);
  const original = zhihuImageUrl(attribs['data-original']);
  // An article's GIF plays only in the copy the page shows: its "original" is a still.
  const url = isGifAddress(shown) ? shown : original || shown;
  if (!url) return null;
  return {
    url,
    width: num(attribs['data-rawwidth']),
    height: num(attribs['data-rawheight']),
    key: attribs['data-original-token'] || imageKey(url),
  };
}

const PARAGRAPHS =new Set(['p', 'div', 'figure', 'figcaption', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'section', 'hr']);

class Reader {
  readonly images = new Map<string, ZhihuImage>();

  private add(image: ZhihuImage | null): void {
    if (image && !this.images.has(image.key)) this.images.set(image.key, image);
  }

  private words(node: HtmlNode, inPre: boolean): string {
    return (node.children ?? []).map((child) => this.text(child, inPre)).join('');
  }

  private linkText(node: HtmlNode, inPre: boolean): string {
    const attribs = node.attribs ?? {};
    const classes = (attribs.class ?? '').split(/\s+/);
    if (classes.includes('comment_img')) {
      const url = zhihuImageUrl(attribs.href);
      if (url) this.add({ url, width: num(attribs['data-width']), height: num(attribs['data-height']), key: imageKey(url) });
      return '';
    }
    if (classes.includes('comment_sticker')) return this.words(node, inPre);
    const href = unwrapZhihuLink(attribs.href ?? '');
    // Its inside is a title, a caption and the address again.
    if (classes.includes('video-box')) return href ? `\n\n${href}\n\n` : '';
    const words = this.words(node, inPre).trim();
    if (!href || classes.includes('member_mention') || isWordLink(href)) return words;
    return isAddress(words, href) ? href : `${words} (${href})`;
  }

  private list(node: HtmlNode, inPre: boolean): string {
    let index = 0;
    const items = (node.children ?? []).flatMap((child) => {
      if (child.name !== 'li') return [];
      index += 1;
      const words = tidy(this.words(child, inPre)).replace(/\n{2,}/g, '\n');
      return words ? [`${node.name === 'ol' ? `${index}.` : '-'} ${words}`] : [];
    });
    return `\n\n${items.join('\n')}\n\n`;
  }

  text(node: HtmlNode, inPre = false): string {
    if (node.type === 'text') return inPre ? node.data ?? '' : (node.data ?? '').replace(/[ \t\r\f]+/g, ' ');
    const name = node.name ?? '';
    if (name === 'script' || name === 'style' || node.type === 'comment') return '';
    if (name === 'br') return '\n';
    if (name === 'img') {
      const attribs = node.attribs ?? {};
      if (attribs.eeimg !== undefined) return attribs.alt?.trim() ? `$${attribs.alt.trim()}$` : '';
      this.add(imageOf(attribs));
      return '';
    }
    if (name === 'a') return this.linkText(node, inPre);
    if (name === 'ul' || name === 'ol') return this.list(node, inPre);
    if (name === 'pre') return `\n\n${this.words(node, true).replace(/\n+$/, '')}\n\n`;
    if (name === 'blockquote') {
      const words = tidy(this.words(node, inPre));
      return words ? `\n\n${words.split('\n').map((line) => `> ${line}`.trimEnd()).join('\n')}\n\n` : '';
    }
    if (name === 'tr') return `\n${(node.children ?? []).filter((cell) => cell.name === 'td' || cell.name === 'th').map((cell) => tidy(this.words(cell, inPre))).join(' | ')}`;
    const words = this.words(node, inPre);
    return PARAGRAPHS.has(name) ? `\n\n${words}\n\n` : words;
  }
}

const ZERO_WIDTH = String.fromCharCode(0x20_0b);

function tidy(text: string): string {
  return text.split(ZERO_WIDTH).join('').replace(/[\t\xa0 ]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
}

/** The text a piece of Zhihu's HTML shows, and its pictures, each once, in order. */
export function readZhihuHtml(html: string): ZhihuHtml {
  // Out of `noscript`, so the copy it holds is read like the other one.
  const $ = load(html.replace(/<\/?noscript[^>]*>/gi, ''), null, false);
  const reader = new Reader();
  const root = $.root()[0] as unknown as HtmlNode;
  const text = tidy(reader.text(root));
  return { text, images: [...reader.images.values()] };
}
