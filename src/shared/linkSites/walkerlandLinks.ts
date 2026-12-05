const HOSTS = new Set(['www.walkerland.com.tw', 'walkerland.com.tw']);
const POST_PATH = /^\/(article|subject)\/view\/(\d{1,12})\/?$/;

export interface WalkerLandLink {
  id: string;
  author: string;
  url: string;
  number: string;
}

export function isWalkerLandHost(host: string): boolean {
  return HOSTS.has(host.toLowerCase());
}

export function parseWalkerLandUrl(raw: string): WalkerLandLink | null {
  const trimmed = raw.trim();
  if (!/walkerland\.com\.tw\//i.test(trimmed)) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port || !isWalkerLandHost(url.hostname)) return null;
  const found = POST_PATH.exec(url.pathname);
  if (!found) return null;
  const [, kind, number] = found;
  return { id: number, author: '', url: `https://www.walkerland.com.tw/${kind}/view/${number}`, number };
}
