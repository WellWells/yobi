import type { PhotoCopy } from '../../../shared/xMedia';
import { px500GroupUrl, px500PhotoUrl } from '../../../shared/linkSites/px500Links';
import { decodeHtmlEntities } from '../../htmlEntities';
import { arr, num, obj, str, type Json } from './jsonPick';
import type { XMedia, XPost } from './xPosts';

/*
 * Parsing what 500px's GraphQL API answers a visitor: a photo, a photo group with its pictures, and
 * the first page of either's comments. Titles and descriptions are the author's own words (the
 * API's AI-made `geminiDetail` is never asked for).
 */

/** Plain text a person wrote; older photos keep it with character references ("black &amp; white"). */
function plain(value: unknown): string {
  return decodeHtmlEntities(str(value)).replace(/\r\n?/g, '\n').trim();
}

/** The site's picture servers (`cdn-resize-prod-com.500px.cloud`). */
export function isPx500MediaHost(host: string): boolean {
  return /\.500px\.cloud$/i.test(host);
}

/** An https URL on a 500px media host; "" for anything else. */
function mediaUrl(value: unknown): string {
  try {
    const url = new URL(str(value));
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
    return isPx500MediaHost(url.hostname) ? url.toString() : '';
  } catch {
    return '';
  }
}

/**
 * The sizes the API names, by the long edge. A visitor's largest is 1,024: the two above it are
 * the same address on a photo whose author keeps the download restricted.
 */
const SIZES = [['size_600', 600], ['size_1024', 1_024], ['size_2048', 2_048], ['size_4k', 4_096]] as const;

/** A photo's picture; null when the API gave no address. `width`/`height` are the original's. */
function photoMedia(photo: Json): XMedia | null {
  const urls = obj(photo.urls);
  const width = num(photo.width);
  const height = num(photo.height);
  const longEdge = Math.max(width, height);
  const copies: PhotoCopy[] = [];
  let image = '';
  for (const [key, edge] of SIZES) {
    const url = mediaUrl(urls?.[key]);
    if (!url || copies.some((copy) => copy.url === url)) continue;
    image = url;
    const scale = longEdge > edge ? edge / longEdge : 1;
    copies.push({ url, width: Math.round(width * scale), height: Math.round(height * scale) });
  }
  if (!image) return null;
  const sized = width > 0 && height > 0;
  const best = copies[copies.length - 1];
  return {
    kind: 'photo',
    image,
    width: sized ? best.width : 0,
    height: sized ? best.height : 0,
    durationMs: 0,
    variants: [],
    ...(sized ? { copies } : {}),
  };
}

/** A field the API writes as text, or might as a number. */
function fact(value: unknown): string {
  return typeof value === 'number' ? String(value) : plain(value);
}

/** A name; a lens or camera the file did not name is "0" on some photos. */
function named(value: unknown): string {
  const text = fact(value);
  return /^0*$/.test(text) ? '' : text;
}

/**
 * A number or fraction above zero, with its unit. One that measures nothing (`0`, `1/∞`,
 * `-1/2147483`: a file that did not say) is left out; the author's own words stay as they are.
 */
function measured(value: unknown, write: (text: string) => string): string {
  const text = fact(value);
  const [, top, bottom = '1'] = /^(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/.exec(text) ?? [];
  if (top !== undefined) return Number(top) > 0 && Number(bottom) > 0 ? write(text) : '';
  return /\p{L}/u.test(text) ? text : '';
}

/** The camera facts on one line; none when the author hides them, which the API still answers. */
function exifLine(photo: Json): string {
  if (photo.hideExif !== false) return '';
  return [
    named(photo.camera),
    named(photo.lens),
    // Some files write the aperture with its own "f/" or "F".
    measured(fact(photo.aperture).replace(/^f\/?\s*(?=\d)/i, ''), (text) => `f/${text}`),
    measured(photo.focalLength, (text) => `${text} mm`),
    measured(photo.shutterSpeed, (text) => `${text} s`),
    measured(photo.iso, (text) => `ISO ${text}`),
  ].filter(Boolean).join(' · ');
}

/** Title and description, either of which may be missing, or only say the other again. */
function words(item: Json, between: string): string {
  return [...new Set([plain(item.title), plain(item.description)])].filter(Boolean).join(between);
}

function timeOf(value: unknown): number {
  const at = Date.parse(str(value));
  return Number.isFinite(at) ? at : 0;
}

function account(value: unknown): { author: string; name: string } {
  const user = obj(value);
  const author = str(user?.username);
  return { author, name: plain(user?.displayName) || author };
}

/** Deleted, private or under review: shown to no visitor. */
function isWithheld(item: Json): boolean {
  return item.isDeleted === true || item.isPrivate === true || item.isInReview === true;
}

function post(item: Json, fields: Pick<XPost, 'id' | 'link' | 'text' | 'media' | 'createdAt'>): XPost {
  return {
    ...account(item.uploader),
    ...fields,
    image: fields.media[0]?.image ?? '',
    replyCount: num(item.commentCount),
    likeCount: num(item.likeCount),
    inReplyTo: '',
    isRepost: false,
    quoteMedia: [],
  };
}

/** A photo: its words, where it was taken and the camera facts its author shows; null when withheld. */
export function px500Photo(photo: Json): XPost | null {
  if (isWithheld(photo)) return null;
  const id = str(photo.id);
  const media = photoMedia(photo);
  const facts = [plain(photo.locationText), exifLine(photo)].filter(Boolean).join('\n');
  return post(photo, {
    id,
    link: px500PhotoUrl(id),
    text: [words(photo, '\n\n'), facts].filter(Boolean).join('\n\n'),
    media: media ? [media] : [],
    createdAt: timeOf(photo.uploadedAt),
  });
}

/**
 * A photo group: its words, then each picture's own ("(2) title"), numbered as the album shows
 * them; null when withheld. Its post id carries the kind: a photo may have the same id.
 */
export function px500Group(group: Json, photos: readonly unknown[]): XPost | null {
  if (isWithheld(group)) return null;
  const id = str(group.id);
  const shown = photos.flatMap((raw) => {
    const photo = obj(raw);
    const media = photo && !isWithheld(photo) ? photoMedia(photo) : null;
    return photo && media ? [{ photo, media }] : [];
  });
  const captions = shown.flatMap(({ photo }, index) => {
    const caption = words(photo, '\n');
    return caption ? [`(${index + 1}) ${caption}`] : [];
  });
  const captionText = captions.join(captions.some((caption) => caption.includes('\n')) ? '\n\n' : '\n');
  return post(group, {
    id: `group-${id}`,
    link: px500GroupUrl(id),
    text: [words(group, '\n\n'), captionText].filter(Boolean).join('\n\n'),
    media: shown.map(({ media }) => media),
    createdAt: timeOf(group.createdAt),
  });
}

/** A comment's words: a mention is stored as `{<user id>}` and named by `mentionedUsers`. */
function commentText(comment: Json): string {
  const names = new Map(arr(comment.mentionedUsers).flatMap((raw) => {
    const user = obj(raw);
    const name = plain(user?.displayName);
    return user && name ? [[str(user.id), name] as const] : [];
  }));
  return plain(comment.content)
    .replace(/\{([^{}]+)\}/g, (token, id: string) => (names.has(id) ? `@${names.get(id)}` : token));
}

/**
 * A page of `pageComments`: each comment followed by the replies that came with it (the first one
 * only), in the site's order, newest comment first. A hidden one is dropped.
 */
export function px500Comments(page: Json, postLink: string): XPost[] {
  const seen = new Set<string>();
  const read = (raw: unknown): XPost[] => {
    const comment = obj(raw);
    const id = str(comment?.id);
    if (!comment || !id || seen.has(id) || comment.isHidden === true || comment.isInReview === true) return [];
    const text = commentText(comment);
    if (!text) return [];
    seen.add(id);
    return [{
      ...account(comment.creator),
      id,
      createdAt: timeOf(comment.createdAt),
      text,
      link: postLink,
      image: '',
      replyCount: num(comment.replyCount),
      likeCount: num(comment.likeCount),
      inReplyTo: str(comment.parentId),
      isRepost: false,
      media: [],
      quoteMedia: [],
    }];
  };
  return arr(page.edges).flatMap((raw) => {
    const node = obj(obj(raw)?.node);
    return node ? [...read(node), ...arr(node.replies).flatMap(read)] : [];
  });
}
