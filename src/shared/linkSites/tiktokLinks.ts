const POST_HOSTS = new Set(['tiktok.com', 'www.tiktok.com', 'm.tiktok.com']);
const SHORT_HOSTS = new Set(['vm.tiktok.com', 'vt.tiktok.com']);

const ACCOUNT = '[A-Za-z0-9._-]{0,30}';
const ID = '\\d{15,20}';
const CODE = '[A-Za-z0-9]{5,16}';

const POST_PATH = new RegExp(`^/@(${ACCOUNT})/(video|photo)/(${ID})/?$`);
const MOBILE_PATH = new RegExp(`^/v/(${ID})(?:\\.html)?/?$`);
const EMBED_PATH = new RegExp(`^/embed(?:/v2)?/(${ID})/?$`);
const SHARE_PATH = new RegExp(`^/t/(${CODE})/?$`);
const SHORT_PATH = new RegExp(`^/(${CODE})/?$`);

export type TikTokLink =
  | { kind: 'video' | 'photo'; id: string; author: string; url: string }
  | { kind: 'short'; id: string; author: ''; url: string };

export function isTikTokHost(host: string): boolean {
  return /(?:^|\.)tiktok\.com$/i.test(host);
}

export function tiktokPageUrl(id: string, author = ''): string {
  return `https://www.tiktok.com/@${author || '_'}/video/${id}`;
}

export function tiktokPostUrl(kind: 'video' | 'photo', id: string, author = ''): string {
  return `https://www.tiktok.com/@${author || '_'}/${kind}/${id}`;
}

function post(kind: 'video' | 'photo', id: string, rawAuthor: string): TikTokLink {
  const author = rawAuthor === '_' ? '' : rawAuthor;
  return { kind, id, author, url: tiktokPostUrl(kind, id, author) };
}

export function parseTikTokUrl(raw: string): TikTokLink | null {
  const trimmed = raw.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (SHORT_HOSTS.has(host)) {
    const code = SHORT_PATH.exec(url.pathname)?.[1];
    return code ? { kind: 'short', id: code, author: '', url: `https://${host}/${code}/` } : null;
  }
  if (!POST_HOSTS.has(host)) return null;
  const share = SHARE_PATH.exec(url.pathname)?.[1];
  if (share) return { kind: 'short', id: share, author: '', url: `https://www.tiktok.com/t/${share}/` };
  const found = POST_PATH.exec(url.pathname);
  if (found) return post(found[2] as 'video' | 'photo', found[3], found[1]);
  const other = MOBILE_PATH.exec(url.pathname)?.[1] ?? EMBED_PATH.exec(url.pathname)?.[1];
  return other ? post('video', other, '') : null;
}

export function parseResolvedTikTokUrl(location: string): Extract<TikTokLink, { kind: 'video' | 'photo' }> | null {
  const link = parseTikTokUrl(location);
  return link && link.kind !== 'short' ? link : null;
}
