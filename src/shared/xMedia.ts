import { expandableQuote } from './expandableQuote';
import { isAccountPost, isMediaOnlyPost, matchPostLink } from './linkSites/rows';
import type { PostSiteId } from './linkSites/types';
import { isGeminiApiBaseUrl, buildByokGroupUrl, buildByokUrl, parseBotPlatform } from './types';
import { LINE_VIDEO_SEND_BYTES, TELEGRAM_UPLOAD_LIMIT_BYTES } from './ytdl';

export type XMediaDestination = 'telegram' | 'lineSelf' | 'line' | 'local' | 'preview';

export const LINE_VIDEO_LIMIT_BYTES = 200_000_000;

export const GEMINI_URL_VIDEO_LIMIT_BYTES = 15_000_000;

export const TELEGRAM_CAPTION_CHARS = 1_000;

export type PostSource = PostSiteId;

export interface XMediaInput {
  source: PostSource;
  url: string;
  id: string;
  author: string;
  prompt: string;
}

export function isStoryLink(input: Pick<XMediaInput, 'source' | 'url'>): boolean {
  return isMediaOnlyPost(input.source, input.url);
}

export function isAccountLink(input: Pick<XMediaInput, 'source' | 'url'>): boolean {
  return isAccountPost(input.source, input.url);
}

export function parseXMediaInput(text: string): XMediaInput | null {
  const match = matchPostLink(text);
  if (!match) return null;
  const { site, url, id, author } = match.ref;
  return { source: site, url, id, author, prompt: match.prompt };
}

export function resolveXMediaDestination(raw: string | undefined, triggerPlatform: string | undefined): XMediaDestination {
  const choice = (raw ?? '').trim().toLowerCase();
  if (choice === 'telegram' || choice === 'line' || choice === 'local' || choice === 'preview') return choice;
  const platform = parseBotPlatform(triggerPlatform);
  return platform === 'telegram' || platform === 'line' || platform === 'lineSelf' ? platform : 'local';
}

export function destinationLimitBytes(destination: XMediaDestination, chatLimitBytes?: number): number | null {
  if (destination === 'telegram') return chatLimitBytes ?? TELEGRAM_UPLOAD_LIMIT_BYTES;
  if (destination === 'lineSelf') return chatLimitBytes ?? LINE_VIDEO_SEND_BYTES;
  if (destination === 'preview') return TELEGRAM_UPLOAD_LIMIT_BYTES;
  if (destination === 'line') return LINE_VIDEO_LIMIT_BYTES;
  return null;
}

export interface SizedVariant {
  url: string;
  bitrate: number;
  height: number;
  sizeBytes: number | null;
}

export function variantBytes(variant: SizedVariant, durationMs: number): number | null {
  if (variant.sizeBytes !== null) return variant.sizeBytes;
  if (variant.bitrate <= 0 || durationMs <= 0) return null;
  return Math.ceil((variant.bitrate * durationMs) / 8_000 * 1.15);
}

export function pickVariant<V extends SizedVariant>(variants: readonly V[], durationMs: number, limitBytes: number | null): V | null {
  const byQuality = [...variants].sort((a, b) => b.bitrate - a.bitrate || b.height - a.height);
  if (limitBytes === null) return byQuality[0] ?? null;
  const fits = byQuality.find((v) => {
    const bytes = variantBytes(v, durationMs);
    return bytes !== null && bytes <= limitBytes;
  });
  if (fits) return fits;
  return byQuality.every((v) => variantBytes(v, durationMs) === null) ? byQuality[0] ?? null : null;
}

export function smallestReadable<V extends SizedVariant>(variants: readonly V[], durationMs: number): V | null {
  const bySize = [...variants].sort((a, b) => a.bitrate - b.bitrate || a.height - b.height);
  return bySize.find((v) => {
    const bytes = variantBytes(v, durationMs);
    return bytes !== null && bytes <= GEMINI_URL_VIDEO_LIMIT_BYTES;
  }) ?? null;
}

export type PhotoSize = 'small' | 'medium' | 'large' | 'orig';

export function photoAtSize(url: string, size: PhotoSize): string {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== 'pbs.twimg.com') return url;
    parsed.search = '';
    parsed.searchParams.set('name', size);
    return parsed.toString();
  } catch {
    return url;
  }
}

export interface PhotoCopy {
  url: string;
  width: number;
  height: number;
}

const COPY_MAX_WIDTH: Record<PhotoSize, number> = { small: 480, medium: 1_080, large: 2_560, orig: Infinity };

export function photoUrl(media: { image: string; copies?: readonly PhotoCopy[] }, size: PhotoSize): string {
  const copies = [...(media.copies ?? [])].sort((a, b) => b.width - a.width);
  if (copies.length === 0) return photoAtSize(media.image, size);
  return (copies.find((c) => c.width <= COPY_MAX_WIDTH[size]) ?? copies[copies.length - 1]).url;
}

const BARE_URL = /https?:\/\/\S+/g;

export function escapePostMarkdown(text: string): string {
  const escape = (part: string): string => part.replace(/([\\`*_[\]~])/g, '\\$1');
  let out = '';
  let last = 0;
  for (const match of text.matchAll(BARE_URL)) {
    out += escape(text.slice(last, match.index)) + match[0];
    last = (match.index ?? 0) + match[0].length;
  }
  return out + escape(text.slice(last));
}

export interface XMessageParts {
  name: string;
  author: string;
  text: string;
  link: string;
  heading?: string | undefined;
}

const FOLD_MIN_LINES = 5;
const FOLD_MIN_CHARS = 250;

export function foldsInTelegram(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.split('\n').length > FOLD_MIN_LINES || Array.from(trimmed).length > FOLD_MIN_CHARS;
}

export function xPostMessage(post: XMessageParts, fold = false): string {
  const who = post.name && post.author ? `${post.name} (@${post.author})` : post.author ? `@${post.author}` : post.name;
  const opening = post.heading?.trim() ? post.heading : escapePostMarkdown(who);
  const text = escapePostMarkdown(post.text);
  const body = fold && foldsInTelegram(post.text) ? expandableQuote(text.trim()) : text;
  return [opening, body, post.link].filter((part) => part.trim()).join('\n\n');
}

export function splitCaption(post: XMessageParts, destination: XMediaDestination, hasMedia: boolean): { caption: string; overflow: string } {
  const message = xPostMessage(post, destination === 'telegram');
  if (!hasMedia || destination !== 'telegram' || Array.from(message).length <= TELEGRAM_CAPTION_CHARS) {
    return { caption: message, overflow: '' };
  }
  return { caption: xPostMessage({ ...post, text: '' }), overflow: message };
}

interface ByokEntry {
  id: string;
  baseUrl: string;
  apiKey?: string;
}

export function autoGeminiReader(instances: readonly ByokEntry[], groups: ReadonlyArray<{ id: string; memberIds: string[] }>): string {
  const gemini = instances.filter((i) => isGeminiApiBaseUrl(i.baseUrl) && (i.apiKey ?? 'set') !== '');
  const ids = new Set(gemini.map((i) => i.id));
  const group = groups.find((g) => g.memberIds.some((id) => ids.has(id)));
  if (group) return buildByokGroupUrl(group.id);
  return gemini[0] ? buildByokUrl(gemini[0].id) : '';
}
