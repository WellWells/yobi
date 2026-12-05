import { load } from 'cheerio';
import type { IfoodieLink } from '../../../shared/linkSites/ifoodieLinks';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost } from './xPosts';
import { tidyPostText } from './postText';

const TEXT = 0;
const PHOTO = 1;
const PHOTO_HOST = /^lh\d\.googleusercontent\.com$/;
const PHOTO_SIZES = [2_048, 1_080, 480] as const;
export function ifoodiePhotoBase(raw: string): string {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !PHOTO_HOST.test(url.hostname)) return '';
    const path = url.pathname.replace(/=[^/]*$/, '');
    return path.length > 1 ? `https://${url.hostname}${path}` : '';
  } catch {
    return '';
  }
}

function photo(base: string): XMedia {
  const copies = PHOTO_SIZES.map((size) => ({ url: `${base}=s${size}`, width: size, height: 0 }));
  return { kind: 'photo', image: copies[0].url, width: 0, height: 0, durationMs: 0, variants: [], copies };
}

function linkText(words: string, href: string): string {
  const text = words.trim();
  if (!text) return '';
  let target = '';
  try {
    const url = new URL(href);
    if (url.protocol === 'https:' || url.protocol === 'http:') target = url.toString();
  } catch {
  }
  if (!target || /^(?:https?:\/\/|www\.)\S+$/i.test(text)) return text;
  return `${text} (${target}) `;
}

function lineText(html: string): string {
  const $ = load(`<body>${html}</body>`);
  $('script, style, img, iframe').remove();
  $('a').each((_, el) => {
    const link = $(el);
    link.replaceWith($('<span></span>').text(linkText(link.text(), link.attr('href') ?? '')));
  });
  $('br').replaceWith('\n');
  return $('body').text();
}

interface Article {
  text: string;
  media: XMedia[];
}

function article(parts: readonly unknown[]): Article {
  const ordered = parts.map(obj).filter((part): part is Json => part !== undefined).sort((a, b) => num(a.seq) - num(b.seq));
  const seen = new Set<string>();
  const media: XMedia[] = [];
  const lines = ordered.map((part) => {
    if (num(part.paraType) === TEXT) return lineText(str(part.text));
    if (num(part.paraType) !== PHOTO) return '';
    const base = ifoodiePhotoBase(str(part.src));
    if (base && !seen.has(base)) {
      seen.add(base);
      media.push(photo(base));
    }
    const caption = str(part.caption).trim();
    return caption ? `\n${caption}\n` : '\n';
  });
  return { text: tidyPostText(lines.join('\n')), media };
}

function nextData(html: string): Json | undefined {
  const $ = load(html);
  try {
    return obj(JSON.parse($('script#__NEXT_DATA__').first().text()));
  } catch {
    return undefined;
  }
}

function tagLine(blog: Json): string {
  const tags = arr(blog.rawTags).map((tag) => tidyPostText(str(tag)).replace(/\s+/g, '_')).filter(Boolean);
  return [...new Set(tags)].map((tag) => `#${tag}`).join(' ');
}

export function ifoodiePost(html: string, link: IfoodieLink): XPost | null {
  const state = obj(obj(obj(nextData(html)?.props)?.initialState)?.post);
  const blog = obj(state?.blogData);
  if (!blog || str(blog.id).toLowerCase() !== link.id) return null;
  const user = obj(blog.user);
  const restaurant = obj(blog.restaurant);
  const { text, media } = article(arr(obj(state?.postData)?.content));
  const title = tidyPostText(str(blog.title));
  const place = [tidyPostText(str(restaurant?.name)), tidyPostText(str(blog.address) || str(restaurant?.address))].filter(Boolean).join(' · ');
  if (!title && !text && media.length === 0) return null;
  const date = num(blog.date);
  return {
    id: link.id,
    author: str(user?.id),
    name: tidyPostText(str(user?.displayName) || str(blog.author)),
    createdAt: date > 0 ? date * 1_000 : 0,
    text: [title, place, text, tagLine(blog)].filter(Boolean).join('\n\n'),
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
