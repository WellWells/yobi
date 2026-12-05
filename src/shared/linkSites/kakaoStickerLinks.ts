const STORE_HOST = 'e.kakao.com';
const SHARE_HOST = 'emoticon.kakao.com';

export type KakaoProductKind = 'emoticon';

const SLUG = /^[a-z0-9][a-z0-9-]{0,119}$/;
const HASHED_ID = /^[A-Za-z0-9_-]{16,64}={0,2}$/;

const PRODUCT_PATH = /^\/t\/([^/]+)\/?$/;
const SHARE_PATH = /^\/items\/([^/]+)\/?$/;

export interface KakaoStickerLink {
  kind: KakaoProductKind;
  id: string;
  url: string;
}

export function kakaoProductUrl(slug: string): string {
  return `https://${STORE_HOST}/t/${slug}`;
}

function kakaoShareUrl(hashedId: string): string {
  return `https://${SHARE_HOST}/items/${hashedId}`;
}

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
