const HOSTS = new Set(['truthsocial.com', 'www.truthsocial.com']);

const ACCOUNT = '[A-Za-z0-9_]{1,30}';
const POST_ID = '\\d{15,20}';

const POST_PATHS = [
  new RegExp(`^/@(${ACCOUNT})/posts/(${POST_ID})/?$`),
  new RegExp(`^/@(${ACCOUNT})/(${POST_ID})/?$`),
  new RegExp(`^/users/(${ACCOUNT})/statuses/(${POST_ID})/?$`),
];

export interface TruthSocialLink {
  id: string;
  author: string;
  url: string;
}

export function truthSocialPostUrl(id: string, account: string): string {
  return `https://truthsocial.com/@${account}/posts/${id}`;
}

export function isTruthSocialHost(host: string): boolean {
  return HOSTS.has(host.toLowerCase());
}

export function parseTruthSocialUrl(raw: string): TruthSocialLink | null {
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
  if (!isTruthSocialHost(url.hostname)) return null;
  for (const pattern of POST_PATHS) {
    const found = pattern.exec(url.pathname);
    if (found) return { id: found[2], author: found[1], url: truthSocialPostUrl(found[2], found[1]) };
  }
  return null;
}
