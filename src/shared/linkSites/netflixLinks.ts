/*
 * Netflix title links: the player's `netflix.com/watch/<id>`, a title's page `netflix.com/title/<id>`
 * (either may sit under a country segment: `/tw/title/<id>`, `/tw-en/title/<id>`), and the browse
 * pages' preview of a title (`?jbv=<id>` on any netflix.com page). Nothing else on the site is this
 * row's, so such a link reaches the agent like any other.
 *
 * The link is rebuilt as `https://www.netflix.com/watch/<id>`: every query parameter (`trackId`,
 * `tctx`, a time) and the fragment are dropped. A series' own id is taken as it is — Netflix plays
 * the episode the account is on.
 */

export interface NetflixLink {
  /** The title's number: a film, an episode, or a series (the episode the account is on). */
  id: string;
  /** `https://www.netflix.com/watch/<id>`. */
  url: string;
}

const HOSTS = new Set(['netflix.com', 'www.netflix.com']);
const ID = /^\d{4,12}$/;
/** An optional country segment (`tw`, `tw-en`), then the player's or the title page's path. */
const TITLE_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:watch|title)\/(\d{4,12})\/?$/i;

/** A host of Netflix's own pages (`netflix.com` and its subdomains). */
export function isNetflixHost(host: string): boolean {
  const h = host.toLowerCase();
  return h === 'netflix.com' || h.endsWith('.netflix.com');
}

/** The player's page of a title. */
export function netflixWatchUrl(id: string): string {
  return `https://www.netflix.com/watch/${id}`;
}

/** An optional country segment, then the search page. */
const SEARCH_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?search\/?$/i;
/** The longest search Netflix's own box takes is far shorter; this only keeps a pasted essay out. */
export const NETFLIX_QUERY_MAX_CHARS = 80;

export interface NetflixSearchLink {
  query: string;
  /** `https://www.netflix.com/search?q=<query>`. */
  url: string;
}

/** Netflix's search page for `query`. */
export function netflixSearchUrl(query: string): string {
  return `https://www.netflix.com/search?q=${encodeURIComponent(query)}`;
}

function searchOf(raw: string): NetflixSearchLink | null {
  const query = raw.replace(/\s+/g, ' ').trim();
  return query && query.length <= NETFLIX_QUERY_MAX_CHARS ? { query, url: netflixSearchUrl(query) } : null;
}

/**
 * One whitespace-free token as a link to Netflix's search page (`netflix.com/search?q=<words>`);
 * null when it is not one. A search page showing a title's preview (`jbv`) is that title's link.
 */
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

/** The site's name, then the words to search for. Nothing but the name is no search. */
const SEARCH_PHRASE = /^netflix[\s:：]+(\S.*)$/is;

/**
 * A whole message that searches Netflix by words ("Netflix JOJO", "netflix: squid game") as the
 * search link it stands for; null for anything else. A message with a link in it is about that
 * link, never a search.
 */
export function netflixSearchPhrase(text: string): string | null {
  const words = SEARCH_PHRASE.exec(text.trim())?.[1] ?? '';
  if (!words || /:\/\//.test(words)) return null;
  return searchOf(words)?.url ?? null;
}

/** One whitespace-free token as a Netflix title link; null when it is not one. */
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
