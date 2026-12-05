import { createHash } from 'node:crypto';
import { FlowUserError } from '../flow/userError';
import { PACK_MAX_STICKERS } from '../lineSticker/meta';

export const KAKAO_API_HOST = 'e.kakao.com';
export const KAKAO_CDN_HOST = 'item.kakaocdn.net';

export function kakaoItemUrl(slug: string): string {
  return `https://${KAKAO_API_HOST}/api/items/${slug}`;
}

export interface KakaoItem {
  slug: string;
  hashedId: string;
  title: string;
  author: string;
  price: { currency: string; value: number } | null;
  cover: string;
  pictures: string[];
  stills: string[];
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

export function kakaoPrice(item: KakaoItem, locale: string): string {
  if (!item.price || item.price.value === 0) return '';
  try {
    return new Intl.NumberFormat(locale || 'en', { style: 'currency', currency: item.price.currency }).format(item.price.value);
  } catch {
    return `${item.price.currency} ${item.price.value}`;
  }
}

export function kakaoSetId(item: Pick<KakaoItem, 'hashedId' | 'slug'>): string {
  return createHash('sha256').update(item.hashedId || `slug:${item.slug}`).digest('hex').slice(0, 20);
}
