import { odyseeWebUrl } from '../../../shared/linkSites/odyseeLinks';
import { arr, num, obj, str, type Json } from './jsonPick';
import { odyseeText } from './odyseeText';
import type { XMedia, XPost } from './xPosts';

export const ODYSEE_REFERER = 'https://odysee.com/';
const FILE_BASE = 'https://player.odycdn.com/v6/streams';
const CARD_WIDTH = 1_280;
const CARD_BASE = `https://thumbnails.odycdn.com/card/s:${CARD_WIDTH}:720/quality:85/plain/`;
const LARGE_WIDTH = 2_560;
const PHOTO_MAX_BYTES = 10_000_000;
export const ARTICLE_MAX_BYTES = 1_048_576;

const IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp',
};

export type OdyseeResolved =
  | { kind: 'post'; claim: Json; isRepost: boolean }
  | { kind: 'missing' }
  | { kind: 'other'; what: string }
  | { kind: 'failed'; what: string };

export function readResolve(body: Json | undefined, uri: string): OdyseeResolved {
  const answered = obj(obj(body?.result)?.[uri]);
  if (!answered) return { kind: 'failed', what: str(obj(body?.error)?.message) || 'no claim in the answer' };
  const error = obj(answered.error);
  if (error) return str(error.name) === 'NOT_FOUND' ? { kind: 'missing' } : { kind: 'other', what: `refused: ${str(error.name)}` };
  const isRepost = str(answered.value_type) === 'repost';
  const claim = isRepost ? obj(answered.reposted_claim) : answered;
  if (!claim) return { kind: 'missing' };
  if (str(claim.value_type) !== 'stream' || !/^[0-9a-f]{40}$/.test(str(claim.claim_id))) {
    return { kind: 'other', what: `not a post: ${str(claim.value_type) || 'no type'}` };
  }
  return { kind: 'post', claim, isRepost };
}

function isLockedClaim(value: Json): boolean {
  if (Number(str(obj(value.fee)?.amount)) > 0) return true;
  return arr(value.tags).some((tag) => /^c:(?:members-only$|unlisted$|purchase|rental)|^(?:purchase|rental):/.test(str(tag)));
}

interface ClaimFile {
  url: string;
  mediaType: string;
  bytes: number;
}

function claimFile(claim: Json, ext: string): ClaimFile | null {
  const value = obj(claim.value);
  const source = obj(value?.source);
  const hash = str(source?.sd_hash);
  if (!value || !source || isLockedClaim(value) || !/^[0-9a-f]{96}$/.test(hash)) return null;
  const bytes = Number(str(source.size));
  return {
    url: `${FILE_BASE}/${str(claim.claim_id)}/${hash.slice(0, 6)}.${ext}`,
    mediaType: str(source.media_type).toLowerCase(),
    bytes: Number.isFinite(bytes) && bytes > 0 ? bytes : 0,
  };
}

export function articleUrl(claim: Json): string | null {
  const file = claimFile(claim, 'md');
  if (!file || str(obj(claim.value)?.stream_type) !== 'document' || file.mediaType !== 'text/markdown') return null;
  return file.bytes <= ARTICLE_MAX_BYTES ? file.url : null;
}

export function coverUrl(claim: Json): string {
  const raw = str(obj(obj(claim.value)?.thumbnail)?.url).trim();
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return '';
  url.hash = '';
  const isJpeg = /\.jpe?g$/i.test(url.toString());
  return `${CARD_BASE}${encodeURIComponent(url.toString())}${isJpeg ? '' : encodeURIComponent('#.jpg')}`;
}

function cover(image: string): XMedia[] {
  return image ? [{ kind: 'photo', image, width: 0, height: 0, durationMs: 0, variants: [] }] : [];
}

function pictureMedia(claim: Json, file: ClaimFile, image: string): XMedia[] {
  const dims = obj(obj(claim.value)?.image);
  const width = num(dims?.width);
  const height = num(dims?.height);
  const ownWidth = Math.max(CARD_WIDTH + 1, file.bytes > PHOTO_MAX_BYTES ? LARGE_WIDTH + 1 : Math.min(width, LARGE_WIDTH));
  const copies = image ? { copies: [{ url: file.url, width: ownWidth, height }, { url: image, width: CARD_WIDTH, height: 0 }] } : {};
  return [{ kind: 'photo', image: file.url, width, height, durationMs: 0, variants: [], ...copies }];
}

function videoMedia(claim: Json, file: ClaimFile, image: string, userAgent: string): XMedia[] {
  const dims = obj(obj(claim.value)?.video);
  const seconds = num(dims?.duration);
  const width = num(dims?.width);
  const height = num(dims?.height);
  return [{
    kind: 'video',
    image,
    width,
    height,
    durationMs: seconds * 1_000,
    variants: [{
      url: file.url,
      bitrate: seconds > 0 ? Math.round((file.bytes * 8) / seconds) : 0,
      width,
      height,
      ...(file.bytes > 0 ? { sizeBytes: file.bytes } : {}),
      headers: { 'User-Agent': userAgent, Referer: ODYSEE_REFERER },
    }],
  }];
}

export function mediaFile(claim: Json): (ClaimFile & { kind: 'video' | 'photo' }) | null {
  const value = obj(claim.value);
  const mediaType = str(obj(value?.source)?.media_type).toLowerCase();
  const type = str(value?.stream_type);
  const ext = type === 'image' ? IMAGE_EXTENSIONS[mediaType] : type === 'video' && mediaType === 'video/mp4' ? 'mp4' : undefined;
  const file = ext ? claimFile(claim, ext) : null;
  return file ? { ...file, kind: type === 'video' ? 'video' : 'photo' } : null;
}

function postMedia(claim: Json, { image, userAgent, fileRefused }: OdyseeParts): XMedia[] {
  const file = fileRefused ? null : mediaFile(claim);
  if (!file) return cover(image);
  return file.kind === 'video' ? videoMedia(claim, file, image, userAgent) : pictureMedia(claim, file, image);
}

function createdAt(claim: Json): number {
  const released = Number(str(obj(claim.value)?.release_time)) * 1_000;
  if (released > 0 && released <= Date.now()) return released;
  return (num(claim.timestamp) || num(obj(claim.meta)?.creation_timestamp)) * 1_000;
}

export interface OdyseeParts {
  isRepost: boolean;
  article: string;
  image: string;
  fileRefused: boolean;
  userAgent: string;
}

export function odyseePost(claim: Json, parts: OdyseeParts): XPost {
  const { isRepost, article, image } = parts;
  const value = obj(claim.value) ?? {};
  const channel = claim.is_channel_signature_valid === false ? undefined : obj(claim.signing_channel);
  const author = str(channel?.name).replace(/^@/, '');
  const title = str(value.title).trim();
  const body = odyseeText(article) || odyseeText(str(value.description));
  return {
    id: str(claim.claim_id),
    author,
    name: str(obj(channel?.value)?.title).trim() || author,
    createdAt: createdAt(claim),
    text: [body.split('\n', 1)[0].trim() === title ? '' : title, body].filter(Boolean).join('\n\n'),
    link: odyseeWebUrl(str(claim.canonical_url)) ?? odyseeWebUrl(str(claim.permanent_url)) ?? '',
    image,
    replyCount: 0,
    likeCount: 0,
    inReplyTo: '',
    isRepost,
    media: postMedia(claim, parts),
    quoteMedia: [],
  };
}

interface Comment {
  id: string;
  parent: string;
  author: string;
  at: number;
  text: string;
}

function comment(raw: unknown): Comment | null {
  const item = obj(raw);
  const id = str(item?.comment_id);
  if (!item || !id || item.is_hidden === true) return null;
  const text = odyseeText(str(item.comment));
  if (!text) return null;
  return { id, parent: str(item.parent_id), author: str(item.channel_name).replace(/^@/, ''), at: num(item.timestamp) * 1_000, text };
}

export interface OdyseeComments {
  total: number;
  replies: XPost[];
}

export function readOdyseeComments(body: Json, link: string): OdyseeComments | null {
  const result = obj(body.result);
  if (!result) return null;
  const all = arr(result.items).map(comment).filter((c): c is Comment => c !== null);
  const byId = new Map(all.map((c) => [c.id, c]));
  const under = new Map<string, Comment[]>();
  for (const c of all) under.set(c.parent, [...(under.get(c.parent) ?? []), c]);
  const replies: XPost[] = [];
  const added = new Set<string>();
  const add = (c: Comment): void => {
    if (added.has(c.id)) return;
    added.add(c.id);
    const answered = byId.get(c.parent)?.author;
    replies.push({
      id: c.id,
      author: c.author,
      name: c.parent ? (answered ? `reply to @${answered}` : 'reply') : '',
      createdAt: c.at,
      text: c.text,
      link,
      image: '',
      replyCount: 0,
      likeCount: 0,
      inReplyTo: c.parent,
      isRepost: false,
      media: [],
      quoteMedia: [],
    });
    for (const child of [...(under.get(c.id) ?? [])].sort((a, b) => a.at - b.at)) add(child);
  };
  for (const c of all) if (!c.parent) add(c);
  for (const c of all) if (!byId.has(c.parent)) add(c);
  return { total: Math.max(num(result.total_items), replies.length), replies };
}
