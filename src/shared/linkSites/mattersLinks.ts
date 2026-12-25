const HOSTS = new Set(['matters.icu', 'matters.town', 'matters.news'].flatMap((host) => [host, `www.${host}`]));
export const MATTERS_ORIGIN = 'https://matters.news';
const SHORT_PATH = /^\/a\/([0-9a-z]{8,16})\/?$/;
const USER_PATH = /^\/@([A-Za-z0-9_.-]{1,40})\/([^/]+)\/?$/;
const MEDIA_HASH = /(?:^|-)(bafy[a-z0-9]{55}|zdpu[a-zA-Z0-9]{45})$/;
const ARTICLE_NUMBER = /^(\d{1,12})(?:-[^/]*)?$/;

export type MattersLookup = { shortHash: string } | { mediaHash: string } | { articleNumber: string };

export interface MattersLink {
  id: string;
  author: string;
  url: string;
  lookup: MattersLookup;
}

export function parseMattersUrl(raw: string): MattersLink | null {
  const trimmed = raw.trim();
  if (!/matters\.(?:icu|town|news)\//i.test(trimmed)) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port || !HOSTS.has(url.hostname)) return null;
  const short = SHORT_PATH.exec(url.pathname);
  if (short) return { id: short[1], author: '', url: `${MATTERS_ORIGIN}/a/${short[1]}`, lookup: { shortHash: short[1] } };
  const user = USER_PATH.exec(url.pathname);
  if (!user) return null;
  const [, name, segment] = user;
  const rebuilt = `${MATTERS_ORIGIN}/@${name}/${segment}`;
  const hash = MEDIA_HASH.exec(segment)?.[1];
  if (hash) return { id: hash, author: name, url: rebuilt, lookup: { mediaHash: hash } };
  const number = ARTICLE_NUMBER.exec(segment)?.[1];
  if (number) return { id: number, author: name, url: rebuilt, lookup: { articleNumber: number } };
  return null;
}

export function mattersArticleUrl(shortHash: string): string {
  return `${MATTERS_ORIGIN}/a/${shortHash}`;
}
