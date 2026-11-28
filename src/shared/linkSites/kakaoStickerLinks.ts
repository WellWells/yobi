/*
 * Kakao emoticon shop links: a product page (`e.kakao.com/t/<slug>`, whatever query the shop's own
 * pages add) and the share link the KakaoTalk app copies (`emoticon.kakao.com/items/<hashed id>`),
 * which answers with a redirect to the product page. A product link is rebuilt from its slug and a
 * share link from its id; every query parameter is dropped, and a share link is only read (never
 * followed) when the product is.
 */

const STORE_HOST = 'e.kakao.com';
const SHARE_HOST = 'emoticon.kakao.com';

/** What a Kakao link sells: an emoticon pack (regular, mini, big or sound alike — the shop says which). */
export type KakaoProductKind = 'emoticon';

/* The shop's slugs are lower-case words joined by hyphens; the hashed id is URL-safe base64. */
const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;
const HASHED_ID = /^[A-Za-z0-9_-]{16,64}={0,2}$/;

const PRODUCT_PATH = /^\/t\/([^/]+)\/?$/;
const SHARE_PATH = /^\/items\/([^/]+)\/?$/;

export interface KakaoStickerLink {
  kind: KakaoProductKind;
  /** The product's slug, or for a share link the hashed id it carries. */
  id: string;
  url: string;
}

/** The shop page of a product, the form every link to it ends up as. */
export function kakaoProductUrl(slug: string): string {
  return `https://${STORE_HOST}/t/${slug}`;
}

function kakaoShareUrl(hashedId: string): string {
  return `https://${SHARE_HOST}/items/${hashedId}`;
}

/** Whether a rebuilt link is a share link, which has to be read once to learn the product. */
export function isKakaoShareUrl(url: string): boolean {
  return url.startsWith(`https://${SHARE_HOST}/`);
}

function segment(raw: string | undefined): string {
  try {
    return decodeURIComponent(raw ?? '');
  } catch {
    return '';
  }
}

/** The product a Kakao shop or share link opens, or null when it is not one. */
export function parseKakaoStickerUrl(raw: string): KakaoStickerLink | null {
  if (!/^https:\/\//i.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.port || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (host === STORE_HOST) {
    const slug = segment(PRODUCT_PATH.exec(url.pathname)?.[1]).toLowerCase();
    return SLUG.test(slug) ? { kind: 'emoticon', id: slug, url: kakaoProductUrl(slug) } : null;
  }
  if (host === SHARE_HOST) {
    const id = segment(SHARE_PATH.exec(url.pathname)?.[1]);
    return HASHED_ID.test(id) ? { kind: 'emoticon', id, url: kakaoShareUrl(id) } : null;
  }
  return null;
}
