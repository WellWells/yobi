/*
 * Pinterest pin links: `/pin/<id>/`, the form search engines list (`/pin/<words>--<id>/`) and where
 * a short link leads (`/pin/<id>/sent/?…`), on any of Pinterest's country hosts; and the app's share
 * link `pin.it/<code>`, which names no pin and is resolved by the reader. A pin is always rebuilt
 * from its id on www.pinterest.com, so a country host is never asked.
 *
 * Boards, profiles, searches and `/ideas/` pages are not this row's: such a link reaches the agent
 * like any other.
 */

/** Two letters or www: Pinterest's `api.`, `ads.` and the like show no pins. */
const PINTEREST_HOST = new RegExp(`^(?:(?:www|[a-z]{2})\\.)?pinterest\\.(?:${[
  'com', 'at', 'be', 'ca', 'ch', 'cl', 'co', 'co\\.at', 'co\\.in', 'co\\.kr', 'co\\.nz', 'co\\.uk', 'com\\.au', 'com\\.bo',
  'com\\.ec', 'com\\.mx', 'com\\.pe', 'com\\.py', 'com\\.uy', 'com\\.vn', 'de', 'dk', 'ec', 'es', 'fr', 'hu', 'id', 'ie', 'in',
  'info', 'it', 'jp', 'kr', 'mx', 'nl', 'nz', 'pe', 'ph', 'pt', 'ru', 'se', 'th', 'tw', 'uk', 'vn',
].join('|')})$`);
const SHORT_HOST = 'pin.it';
/** Where a short link's redirect goes on to another one, still naming no pin. */
const SHORTENER_HOST = 'api.pinterest.com';

/** A slug may hold anything but a slash; the id is what follows its last "--". */
const PIN_PATH = /^\/pin\/(?:(?:(?!%2[fF])[^/])*--)?(\d{6,25})(?:\/(?:sent\/?)?)?$/;
const CODE_PATH = /^\/([A-Za-z0-9]{5,20})\/?$/;
const SHORTENER_PATH = /^\/url_shortener\/[A-Za-z0-9]{5,20}\/redirect\/?$/;

export type PinterestLink =
  /** One pin, at the address it is read at. */
  | { kind: 'post'; id: string; author: ''; url: string }
  /** A share code, not yet resolved; `url` is where its redirect is read. */
  | { kind: 'short'; id: string; author: ''; url: string };

/** A pin's own address. */
export function pinterestPinUrl(id: string): string {
  return `https://www.pinterest.com/pin/${id}/`;
}

/** Whether a host is one of Pinterest's own, in any country. */
export function isPinterestHost(host: string): boolean {
  return PINTEREST_HOST.test(host.toLowerCase());
}

function webUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  return url.username || url.password || url.port ? null : url;
}

/**
 * A Pinterest pin link or pin.it share link; null for anything else. http(s) with no user, password
 * or port; the scheme may be left out, as every post row takes it. The query is dropped.
 */
export function parsePinterestUrl(raw: string): PinterestLink | null {
  const url = webUrl(raw);
  if (!url) return null;
  if (url.hostname.toLowerCase() === SHORT_HOST) {
    const code = CODE_PATH.exec(url.pathname)?.[1];
    return code ? { kind: 'short', id: code, author: '', url: `https://${SHORT_HOST}/${code}` } : null;
  }
  if (!isPinterestHost(url.hostname)) return null;
  const id = PIN_PATH.exec(url.pathname)?.[1];
  return id ? { kind: 'post', id, author: '', url: pinterestPinUrl(id) } : null;
}

/** What a share link's redirect names. */
export type PinterestRedirect =
  | { kind: 'pin'; id: string }
  /** Pinterest's own shortener: its redirect is read next. */
  | { kind: 'hop'; url: string }
  /** Pinterest's front page, where a code it does not know leads. */
  | { kind: 'expired' }
  /** A board, a profile, or a page off Pinterest; its address without the query, which names who shared it. */
  | { kind: 'other'; url: string };

export function pinterestRedirect(location: string, from: string): PinterestRedirect {
  let url: URL;
  try {
    url = new URL(location, from);
  } catch {
    return { kind: 'other', url: location };
  }
  const target = url.protocol === 'https:' ? parsePinterestUrl(url.toString()) : null;
  if (target?.kind === 'post') return { kind: 'pin', id: target.id };
  if (url.protocol === 'https:' && url.hostname === SHORTENER_HOST && !url.port && SHORTENER_PATH.test(url.pathname)) {
    return { kind: 'hop', url: `https://${SHORTENER_HOST}${url.pathname}` };
  }
  if (isPinterestHost(url.hostname) && url.pathname === '/') return { kind: 'expired' };
  return { kind: 'other', url: `${url.protocol}//${url.host}${url.pathname}` };
}
