const HOSTS = new Set(['vocus.cc', 'www.vocus.cc']);
const ARTICLE_PATH = /^\/article\/(?:amp\/)?([0-9a-f]{24})\/?$/i;
const WRITER_PATH = /^\/@([A-Za-z0-9._-]{1,64})\/([0-9a-f]{24})\/?$/i;

export interface VocusLink {
  id: string;
  author: string;
  url: string;
}

export function parseVocusUrl(raw: string): VocusLink | null {
  const trimmed = raw.trim();
  if (!/vocus\.cc\//i.test(trimmed)) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port || !HOSTS.has(url.hostname)) return null;
  const article = ARTICLE_PATH.exec(url.pathname);
  const writer = article ? null : WRITER_PATH.exec(url.pathname);
  const id = (article?.[1] ?? writer?.[2])?.toLowerCase();
  if (!id) return null;
  return { id, author: writer?.[1] ?? '', url: `https://vocus.cc/article/${id}` };
}

export function isVocusHost(host: string): boolean {
  return HOSTS.has(host.toLowerCase());
}
