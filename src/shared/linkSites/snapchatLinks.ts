const HOSTS = new Set(['snapchat.com', 'www.snapchat.com']);

const OLD_HOST = 'story.snapchat.com';

const ID = '([A-Za-z0-9_-]{20,120})';
const ACCOUNT = '([A-Za-z0-9][A-Za-z0-9._-]{0,29})';
const SPOTLIGHT_PATH = new RegExp(`^/(?:(?:@|add/)${ACCOUNT}/)?spotlight/${ID}(?:/embed)?/?$`);
const PROFILE_PATH = new RegExp(`^/p/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/spotlight/${ID}/?$`, 'i');
const OLD_PATH = new RegExp(`^/(?:@${ACCOUNT}/spotlight|spotlight|o)/${ID}/?$`);
const ACCOUNT_NAME = new RegExp(`^${ACCOUNT}$`);

export interface SnapchatLink {
  id: string;
  author: string;
  url: string;
}

export function snapchatSpotlightUrl(id: string, account = ''): string {
  return `https://www.snapchat.com/${ACCOUNT_NAME.test(account) ? `@${account}/` : ''}spotlight/${id}`;
}

export function isSnapchatHost(host: string): boolean {
  return HOSTS.has(host.toLowerCase());
}

export function parseSnapchatUrl(raw: string): SnapchatLink | null {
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
  const { hostname, pathname } = url;
  const named = hostname === OLD_HOST ? OLD_PATH.exec(pathname) : isSnapchatHost(hostname) ? SPOTLIGHT_PATH.exec(pathname) : null;
  const id = named?.[2] ?? (isSnapchatHost(hostname) ? PROFILE_PATH.exec(pathname)?.[1] : undefined);
  if (!id) return null;
  const author = named?.[1] ?? '';
  return { id, author, url: snapchatSpotlightUrl(id, author) };
}
