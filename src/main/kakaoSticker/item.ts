import { createHash } from 'node:crypto';
import { FlowUserError } from '../flow/userError';
import { PACK_MAX_STICKERS } from '../lineSticker/meta';

/*
 * A Kakao emoticon pack as the shop's own page loads it: `https://e.kakao.com/api/items/<slug>`,
 * public JSON. Only its structure is read, never its wording: the title is whatever the shop calls the
 * pack (Korean only — the shop has no other language), each emoticon is its `animatedUrl` (an
 * animated WebP for a moving pack, a PNG for a still one: what it is is read from its bytes), and
 * a sound pack's sound is left out, as LINE's is.
 */

export const KAKAO_API_HOST = 'e.kakao.com';
/** The CDN every picture of a pack is on. */
export const KAKAO_CDN_HOST = 'item.kakaocdn.net';

export function kakaoItemUrl(slug: string): string {
  return `https://${KAKAO_API_HOST}/api/items/${slug}`;
}

export interface KakaoItem {
  slug: string;
  /** The shop's own id of the pack (what its share link carries); "" when the answer has none. */
  hashedId: string;
  title: string;
  author: string;
  /** The price as the shop gives it: an ISO currency and an amount; null when there is none. */
  price: { currency: string; value: number } | null;
  /** The pack's picture, as the shop shows it in lists; "" when there is none. */
  cover: string;
  /** Each emoticon's picture, in the shop's order. */
  pictures: string[];
  /** Each emoticon's still picture (a PNG), in the same order; "" for one that has none. */
  stills: string[];
  /** A pack of small emoticons (180 px), the kind KakaoTalk sends inline with text. */
  mini: boolean;
}

function notFound(slug: string): FlowUserError {
  return new FlowUserError('flow.error.kakaoStickerNotFound', {}, `Kakao has no emoticon pack ${slug}`);
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** A picture's address, kept only when it is on the shop's CDN. */
function cdnUrl(value: unknown): string {
  const raw = text(value);
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && url.hostname === KAKAO_CDN_HOST && !url.username && !url.password && !url.port ? url.href : '';
  } catch {
    return '';
  }
}

function priceOf(value: unknown): KakaoItem['price'] {
  const price = record(value);
  const currency = text(price.currency).toUpperCase();
  const amount = Number(text(price.value) || price.value);
  return /^[A-Z]{3}$/.test(currency) && Number.isFinite(amount) && amount >= 0 ? { currency, value: amount } : null;
}

/** The pack from the shop's answer; a pack with no emoticons is one the shop does not have. */
export function parseKakaoItem(slug: string, json: unknown): KakaoItem {
  const root = record(json);
  const hero = record(root.hero);
  const contents = record(root.contents);
  const items = Array.isArray(contents.items) ? contents.items : [];
  const pictures = items.map((entry) => {
    const item = record(entry);
    return cdnUrl(item.animatedUrl) || cdnUrl(item.thumbnailUrl);
  });
  if (pictures.length === 0 || pictures.some((picture) => !picture)) throw notFound(slug);
  if (pictures.length > PACK_MAX_STICKERS) {
    throw new FlowUserError('flow.error.kakaoStickerUnsupported', { count: String(pictures.length) },
      `Kakao pack ${slug} has ${pictures.length} emoticons, more than one Telegram set takes`);
  }
  return {
    slug,
    hashedId: text(hero.hashedId),
    title: text(hero.title) || text(hero.titleKo),
    author: text(record(root.creator).name),
    price: priceOf(hero.price),
    cover: cdnUrl(contents.mainThumbnailUrl) || cdnUrl(hero.imageUrl),
    pictures,
    stills: items.map((entry) => cdnUrl(record(entry).thumbnailUrl)),
    mini: contents.isMini === true,
  };
}

/** The price in the interface's language ("₩3,750", "KRW 3,750"); "" when there is none or it is free. */
export function kakaoPrice(item: KakaoItem, locale: string): string {
  if (!item.price || item.price.value === 0) return '';
  try {
    return new Intl.NumberFormat(locale || 'en', { style: 'currency', currency: item.price.currency }).format(item.price.value);
  } catch {
    return `${item.price.currency} ${item.price.value}`;
  }
}

/**
 * The pack's part of a Telegram set name (`setKey('kakao', …)`): a slug may be 120 characters and a
 * set's key 26, so the pack is named by 20 hex digits of a hash of the shop's own id (its slug when
 * the answer gives none). The same pack always gets the same key, so a set made once is found again.
 */
export function kakaoSetId(item: Pick<KakaoItem, 'hashedId' | 'slug'>): string {
  return createHash('sha256').update(item.hashedId || `slug:${item.slug}`).digest('hex').slice(0, 20);
}
