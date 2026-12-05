const LINE_STORE_HOST = 'store.line.me';
const SHARE_HOSTS: ReadonlySet<string> = new Set(['line.me', LINE_STORE_HOST]);

export type LineProductKind = 'sticker' | 'emoji' | 'theme';

const ID_PATTERN: Readonly<Record<LineProductKind, RegExp>> = {
  sticker: /^\d{1,12}$/,
  emoji: /^[0-9a-f]{24}$/,
  theme: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
};

const SHOP: Readonly<Record<LineProductKind, string>> = { sticker: 'stickershop', emoji: 'emojishop', theme: 'themeshop' };

const PRODUCT_PATH = /^\/(stickershop|emojishop|themeshop)\/product\/([0-9A-Za-z-]{1,40})(?:\/[A-Za-z-]{2,10})?\/?$/;
const KIND_OF_SHOP: Readonly<Record<string, LineProductKind>> = { stickershop: 'sticker', emojishop: 'emoji', themeshop: 'theme' };

export interface LineStickerLink {
  kind: LineProductKind;
  id: string;
  url: string;
}

export function lineShopUrl(kind: LineProductKind, id: string): string {
  return `https://${LINE_STORE_HOST}/${SHOP[kind]}/product/${id}`;
}

function linkOf(kind: LineProductKind, rawId: string | null | undefined): LineStickerLink | null {
  const id = (rawId ?? '').toLowerCase();
  return ID_PATTERN[kind].test(id) ? { kind, id, url: lineShopUrl(kind, id) } : null;
}

function shareLink(url: URL): LineStickerLink | null {
  const path = url.pathname;
  const sticker = /^\/S\/sticker\/([^/]+)\/?$/.exec(path)?.[1];
  if (sticker) return linkOf('sticker', sticker);
  if (/^\/S\/emoji\/?$/.test(path)) return linkOf('emoji', url.searchParams.get('id'));
  if (/^\/S\/shop\/theme\/detail\/?$/.test(path)) return linkOf('theme', url.searchParams.get('id'));
  return null;
}

export function parseLineStickerUrl(raw: string): LineStickerLink | null {
  if (!/^https:\/\//i.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  if (url.port || url.username || url.password || !SHARE_HOSTS.has(host)) return null;
  if (url.pathname.startsWith('/S/')) return shareLink(url);
  if (host !== LINE_STORE_HOST) return null;
  const product = PRODUCT_PATH.exec(url.pathname);
  const kind = product ? KIND_OF_SHOP[product[1] ?? ''] : undefined;
  return kind ? linkOf(kind, product?.[2]) : null;
}
