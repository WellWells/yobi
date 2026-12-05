const HOSTS = new Set(['ifoodie.tw', 'www.ifoodie.tw']);
const POST_PATH = /^\/post\/([0-9a-f]{24})(?:-[^/]*)?\/?$/i;

export interface IfoodieLink {
  id: string;
  author: string;
  url: string;
}

export function parseIfoodieUrl(raw: string): IfoodieLink | null {
  const trimmed = raw.trim();
  if (!/^(?:https?:\/\/)?(?:www\.)?ifoodie\.tw\//i.test(trimmed)) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port || !HOSTS.has(url.hostname)) return null;
  const id = POST_PATH.exec(url.pathname)?.[1]?.toLowerCase();
  return id ? { id, author: '', url: `https://ifoodie.tw/post/${id}` } : null;
}

export function isIfoodieHost(host: string): boolean {
  return HOSTS.has(host.toLowerCase());
}
