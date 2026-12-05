const PINTEREST_HOST = new RegExp(`^(?:(?:www|[a-z]{2})\\.)?pinterest\\.(?:${[
  'com', 'at', 'be', 'ca', 'ch', 'cl', 'co', 'co\\.at', 'co\\.in', 'co\\.kr', 'co\\.nz', 'co\\.uk', 'com\\.au', 'com\\.bo',
  'com\\.ec', 'com\\.mx', 'com\\.pe', 'com\\.py', 'com\\.uy', 'com\\.vn', 'de', 'dk', 'ec', 'es', 'fr', 'hu', 'id', 'ie', 'in',
  'info', 'it', 'jp', 'kr', 'mx', 'nl', 'nz', 'pe', 'ph', 'pt', 'ru', 'se', 'th', 'tw', 'uk', 'vn',
].join('|')})$`);
const SHORT_HOST = 'pin.it';
const SHORTENER_HOST = 'api.pinterest.com';

const PIN_PATH = /^\/pin\/(?:(?:(?!%2[fF])[^/])*--)?(\d{6,25})(?:\/(?:sent\/?)?)?$/;
const CODE_PATH = /^\/([A-Za-z0-9]{5,20})\/?$/;
const SHORTENER_PATH = /^\/url_shortener\/[A-Za-z0-9]{5,20}\/redirect\/?$/;

export type PinterestLink =
  | { kind: 'post'; id: string; author: ''; url: string }
  | { kind: 'short'; id: string; author: ''; url: string };

export function pinterestPinUrl(id: string): string {
  return `https://www.pinterest.com/pin/${id}/`;
}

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

export type PinterestRedirect =
  | { kind: 'pin'; id: string }
  | { kind: 'hop'; url: string }
  | { kind: 'expired' }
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
