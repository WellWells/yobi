import type { PhotoCopy } from '../../../shared/xMedia';
import { arr, num, obj, str, type Json } from './jsonPick';
import { audienceFromFlag, type PostAudience } from './postAudience';
import type { XMedia } from './xPosts';

/*
 * The parts of a status Mastodon's API answers that every site built on it shares (Mastodon's own
 * servers, Truth Social): its attachments, its time and who it is shown to. The text, the links,
 * the quote and the hosts files may come from are each site's own.
 */

/** The file address as it may be used, or "": a site takes only its own hosts. */
export type MediaUrl = (value: unknown) => string;

/**
 * The widest an original is called: the servers make one copy besides it, some 480 px wide, so an
 * original over the size a chat asks for would lose to that thumbnail.
 */
const ORIGINAL_COPY_WIDTH = 2_560;

/** A picture: its original and the smaller copy the site shows in the timeline. */
function photoMedia(attachment: Json, mediaUrl: MediaUrl): XMedia | null {
  const meta = obj(attachment.meta);
  const copies: PhotoCopy[] = [];
  const seen = new Set<string>();
  for (const [key, size] of [['preview_url', 'small'], ['url', 'original']] as const) {
    const url = mediaUrl(attachment[key]);
    const dims = obj(meta?.[size]);
    const width = num(dims?.width);
    const height = num(dims?.height);
    if (!url || seen.has(url) || width <= 0 || height <= 0) continue;
    seen.add(url);
    copies.push({ url, width: Math.min(width, ORIGINAL_COPY_WIDTH), height });
  }
  const original = mediaUrl(attachment.url);
  if (!original) return null;
  const dims = obj(meta?.original);
  return {
    kind: 'photo',
    image: original,
    width: num(dims?.width),
    height: num(dims?.height),
    durationMs: 0,
    variants: [],
    // Without the original's size, the small copy alone would be what every chat gets.
    ...(copies.some((copy) => copy.url === original) ? { copies } : {}),
  };
}

/** A video (`video`) or a looping one (`gifv`): the one mp4 the site keeps, and its poster. */
function videoMedia(attachment: Json, kind: 'video' | 'gif', mediaUrl: MediaUrl): XMedia | null {
  const url = mediaUrl(attachment.url);
  if (!url) return null;
  const original = obj(obj(attachment.meta)?.original);
  const width = num(original?.width);
  const height = num(original?.height);
  return {
    kind,
    image: mediaUrl(attachment.preview_url),
    width,
    height,
    durationMs: Math.round(num(original?.duration) * 1_000),
    variants: [{ url, bitrate: num(original?.bitrate), width, height }],
  };
}

/** A post's pictures and videos, in order; an attachment still being processed has no file yet. */
export function statusMedia(status: Json, mediaUrl: MediaUrl): XMedia[] {
  return arr(status.media_attachments).flatMap((raw) => {
    const attachment = obj(raw);
    if (!attachment || (str(attachment.processing) && str(attachment.processing) !== 'complete')) return [];
    const type = str(attachment.type);
    const media = type === 'image' ? photoMedia(attachment, mediaUrl)
      : type === 'video' ? videoMedia(attachment, 'video', mediaUrl)
        : type === 'gifv' ? videoMedia(attachment, 'gif', mediaUrl)
          : null;
    return media ? [media] : [];
  });
}

/** The picture that stands for a post: its first media's, else the quoted post's, else its link card's. */
export function statusImage(media: readonly XMedia[], quoteMedia: readonly XMedia[], status: Json, mediaUrl: MediaUrl): string {
  const first = media[0] ?? quoteMedia[0];
  if (!first) return mediaUrl(obj(status.card)?.image);
  return first.kind === 'photo' ? first.image : first.image || first.variants[0]?.url || '';
}

/** Public and unlisted posts are anyone's to read; followers-only and direct ones are not. */
export function statusAudience(status: Json): PostAudience {
  const visibility = str(status.visibility);
  if (!visibility) return 'unknown';
  return audienceFromFlag(visibility === 'public' || visibility === 'unlisted');
}

export function statusCreatedAt(status: Json): number {
  const at = Date.parse(str(status.created_at));
  return Number.isFinite(at) ? at : 0;
}

/** Whether an API answer is a status at all (an error answers `{"error": …}`). */
export function isStatus(answer: Json): boolean {
  return /^\d+$/.test(str(answer.id)) && typeof answer.content === 'string';
}

/** The post quoted under its own text: each line of "name: text" as a quote. */
export function quoteBlock(name: string, text: string): string {
  const lines = `${name ? `${name}: ` : ''}${text}`.split('\n');
  return lines.map((line) => `> ${line}`).join('\n');
}
