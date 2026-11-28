import { FlowUserError } from '../flow/userError';

/** How a pack's stickers are stored: still pictures, animated ones, or full-screen animated ones. */
export type PackKind = 'static' | 'animation' | 'popup';
/** Which LINE shop the pack is from: a sticker pack, or an emoji pack (an emoji pack is never `popup`). */
export type PackShop = 'sticker' | 'emoji';

export interface PackMeta {
  id: string;
  /** The pack's title by the shop's language code (`en`, `zh-Hant`, `ja`…). */
  titles: Record<string, string>;
  authors: Record<string, string>;
  /** The stickers in the shop's own order. */
  stickerIds: string[];
  kind: PackKind;
  /** The shop's own name for the kind, kept for the log and for an unsupported pack's message. */
  resourceType: string;
  shop: PackShop;
}

/* A sound pack is its silent kind: the sound is dropped. Any other type has another archive layout. */
const KINDS: ReadonlyMap<string, PackKind> = new Map([
  ['STATIC', 'static'],
  ['ANIMATION', 'animation'],
  ['ANIMATION_SOUND', 'animation'],
  ['POPUP', 'popup'],
  ['POPUP_SOUND', 'popup'],
]);

/** What one `createNewStickerSet` takes: the set is made in a single call (a LINE pack has 40 at most). */
export const PACK_MAX_STICKERS = 50;

const CDN = 'https://stickershop.line-scdn.net/stickershop/v1';
const EMOJI_CDN = 'https://stickershop.line-scdn.net/sticonshop/v1';

export function PACK_META_URL(id: string): string {
  return `${CDN}/product/${id}/iphone/productInfo.meta`;
}

/** A still pack ships `stickers@2x.zip`; the animated kinds are only in `stickerpack@2x.zip`. */
export function PACK_ZIP_URL(id: string, kind: PackKind): string {
  return `${CDN}/product/${id}/iphone/${kind === 'static' ? 'stickers@2x.zip' : 'stickerpack@2x.zip'}`;
}

/** The picture the shop shows the pack by: its own cover (240 × 240), not its first sticker. */
export function PACK_COVER_URL(id: string): string {
  return `${CDN}/product/${id}/iphone/main@2x.png`;
}

export function EMOJI_META_URL(id: string): string {
  return `${EMOJI_CDN}/product/${id}/iphone/meta.json`;
}

/** A still emoji pack's pictures are in `package.zip`; the animated ones only in `package_animation.zip`. */
export function EMOJI_ZIP_URL(id: string, kind: PackKind): string {
  return `${EMOJI_CDN}/${id}/sticon/iphone/${kind === 'static' ? 'package.zip' : 'package_animation.zip'}`;
}

/** The picture the emoji shop shows the pack by. */
export function EMOJI_COVER_URL(id: string): string {
  return `${EMOJI_CDN}/product/${id}/iPhone/main.png`;
}

/** The archive the pack's pictures come in. */
export function packZipUrl(meta: PackMeta): string {
  return meta.shop === 'emoji' ? EMOJI_ZIP_URL(meta.id, meta.kind) : PACK_ZIP_URL(meta.id, meta.kind);
}

/** The pack's own cover, as its shop shows it. */
export function packCoverUrl(meta: PackMeta): string {
  return meta.shop === 'emoji' ? EMOJI_COVER_URL(meta.id) : PACK_COVER_URL(meta.id);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textsOf(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const texts: Record<string, string> = {};
  for (const [language, text] of Object.entries(value)) {
    const line = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
    if (line) texts[language] = line;
  }
  return texts;
}

function stickerIdOf(entry: unknown): string | null {
  const id = isRecord(entry) ? entry.id : undefined;
  const text = typeof id === 'number' || typeof id === 'string' ? String(id) : '';
  return /^\d{1,20}$/.test(text) ? text : null;
}

function notFound(id: string, shop: PackShop = 'sticker'): FlowUserError {
  return new FlowUserError('flow.error.lineStickerNotFound', {}, `LINE has no ${shop} pack ${id}`);
}

function tooMany(id: string, resourceType: string, count: number): FlowUserError {
  return new FlowUserError('flow.error.lineStickerUnsupported', { type: resourceType }, `LINE pack ${id} has ${count} pictures, more than one sticker set is made of`);
}

/**
 * A pack's `productInfo.meta` as read. An id the shop does not know answers with nothing a pack
 * could be made of; a kind of pack Yobi cannot convert is refused by its own name.
 */
export function parsePackMeta(id: string, json: unknown): PackMeta {
  if (!isRecord(json) || !Array.isArray(json.stickers)) throw notFound(id);
  const stickerIds = json.stickers.flatMap((entry) => stickerIdOf(entry) ?? []);
  if (stickerIds.length === 0) throw notFound(id);
  const resourceType = typeof json.stickerResourceType === 'string' ? json.stickerResourceType : '';
  const kind = KINDS.get(resourceType);
  if (!kind) {
    throw new FlowUserError('flow.error.lineStickerUnsupported', { type: resourceType || '?' }, `LINE sticker pack ${id} is of type "${resourceType}", which is not supported`);
  }
  if (stickerIds.length > PACK_MAX_STICKERS) throw tooMany(id, resourceType, stickerIds.length);
  return { id, titles: textsOf(json.title), authors: textsOf(json.author), stickerIds, kind, resourceType, shop: 'sticker' };
}

/* An emoji pack names its kind only when it moves; a still one leaves the field out. */
const EMOJI_KINDS: ReadonlyMap<string, PackKind> = new Map([
  ['STATIC', 'static'],
  ['ANIMATION', 'animation'],
]);

/**
 * An emoji pack's `meta.json` as read: the emoji in the shop's order (`orders`, "001"…). It has no
 * title or author; those are on the shop page.
 */
export function parseEmojiMeta(id: string, json: unknown): PackMeta {
  if (!isRecord(json) || !Array.isArray(json.orders)) throw notFound(id, 'emoji');
  const stickerIds = json.orders.flatMap((order) => (typeof order === 'string' && /^\d{3}$/.test(order) ? [order] : []));
  if (stickerIds.length === 0) throw notFound(id, 'emoji');
  const resourceType = typeof json.sticonResourceType === 'string' ? json.sticonResourceType : 'STATIC';
  const kind = EMOJI_KINDS.get(resourceType);
  if (!kind) {
    throw new FlowUserError('flow.error.lineStickerUnsupported', { type: resourceType || '?' }, `LINE emoji pack ${id} is of type "${resourceType}", which is not supported`);
  }
  if (stickerIds.length > PACK_MAX_STICKERS) throw tooMany(id, resourceType, stickerIds.length);
  return { id, titles: {}, authors: {}, stickerIds, kind, resourceType, shop: 'emoji' };
}

/* The shop's language codes for the app locales that do not share their name. */
const SHOP_LANGUAGE: Readonly<Record<string, string>> = { 'zh-TW': 'zh-Hant', 'zh-HK': 'zh-Hant', 'zh-CN': 'zh-Hans' };

function inLanguage(texts: Record<string, string>, locale: string): string {
  const candidates = [SHOP_LANGUAGE[locale], locale, locale.split('-')[0], 'en'];
  for (const language of candidates) {
    const text = language ? texts[language] : undefined;
    if (text) return text;
  }
  return Object.values(texts)[0] ?? '';
}

/** The pack's title in the app's language, else English, else whichever it has, else its id. */
export function packTitle(meta: PackMeta, locale: string): string {
  return inLanguage(meta.titles, locale) || `LINE ${meta.id}`;
}

/** The pack's author in the app's language; "" when the pack names none. */
export function packAuthor(meta: PackMeta, locale: string): string {
  return inLanguage(meta.authors, locale);
}
