export interface NetflixLink {
  id: string;
  url: string;
}

const HOSTS = new Set(['netflix.com', 'www.netflix.com']);
const ID = /^\d{4,12}$/;
const TITLE_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:watch|title)\/(\d{4,12})\/?$/i;

export function isNetflixHost(host: string): boolean {
  const h = host.toLowerCase();
  return h === 'netflix.com' || h.endsWith('.netflix.com');
}

export function netflixWatchUrl(id: string): string {
  return `https://www.netflix.com/watch/${id}`;
}

const SEARCH_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?search\/?$/i;
export const NETFLIX_QUERY_MAX_CHARS = 80;

export interface NetflixSearchLink {
  query: string;
  url: string;
}

export function netflixSearchUrl(query: string): string {
  return `https://www.netflix.com/search?q=${encodeURIComponent(query)}`;
}

function searchOf(raw: string): NetflixSearchLink | null {
  const query = raw.replace(/\s+/g, ' ').trim();
  return query && query.length <= NETFLIX_QUERY_MAX_CHARS ? { query, url: netflixSearchUrl(query) } : null;
}

export function parseNetflixSearchUrl(token: string): NetflixSearchLink | null {
  if (!/^https?:\/\//i.test(token)) return null;
  let url: URL;
  try {
    url = new URL(token);
  } catch {
    return null;
  }
  if (!HOSTS.has(url.hostname.toLowerCase()) || url.username || url.password || url.port) return null;
  if (!SEARCH_PATH.test(url.pathname) || url.searchParams.has('jbv')) return null;
  return searchOf(url.searchParams.get('q') ?? '');
}

const SEARCH_PHRASE = /^netflix[\s:：]+(\S.*)$/is;

export function netflixSearchPhrase(text: string): string | null {
  const words = SEARCH_PHRASE.exec(text.trim())?.[1] ?? '';
  if (!words || /:\/\//.test(words)) return null;
  return searchOf(words)?.url ?? null;
}

export function parseNetflixUrl(token: string): NetflixLink | null {
  if (!/^https?:\/\//i.test(token)) return null;
  let url: URL;
  try {
    url = new URL(token);
  } catch {
    return null;
  }
  if (!HOSTS.has(url.hostname.toLowerCase()) || url.username || url.password || url.port) return null;
  const id = TITLE_PATH.exec(url.pathname)?.[1] ?? url.searchParams.get('jbv') ?? '';
  return ID.test(id) ? { id, url: netflixWatchUrl(id) } : null;
}
