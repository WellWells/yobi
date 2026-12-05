const HOSTS = new Set(['9gag.com', 'www.9gag.com', 'm.9gag.com']);

const POST_PATH = /^\/gag\/([A-Za-z0-9]{5,10}|\d{1,4})(?:\/[^/]+)?\/?$/;

export interface NineGagLink {
  id: string;
  author: string;
  url: string;
}

export function nineGagPostUrl(id: string): string {
  return `https://9gag.com/gag/${id}`;
}

export function isNineGagHost(host: string): boolean {
  return HOSTS.has(host.toLowerCase());
}

export function parseNineGagUrl(raw: string): NineGagLink | null {
  const trimmed = raw.trim();
  if (/\s/.test(trimmed)) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  if (!isNineGagHost(url.hostname)) return null;
  const found = POST_PATH.exec(url.pathname);
  return found ? { id: found[1], author: '', url: nineGagPostUrl(found[1]) } : null;
}
