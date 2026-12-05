const HOSTS = new Set(['500px.com', 'www.500px.com']);

const LEGACY_ID = '\\d{1,12}';
const NODE_ID = '(?=\\d*[A-Za-z])[A-Za-z0-9]{8,20}';

const PHOTO_PATH = new RegExp(`^/photo/(${LEGACY_ID}|${NODE_ID})(?:/.*)?$`);
const GROUP_PATH = new RegExp(`^/photo-group/(${NODE_ID})/?$`);
const ALL_DIGITS = /^\d+$/;

export type Px500Kind = 'photo' | 'legacy' | 'group';

export interface Px500Link {
  id: string;
  author: string;
  url: string;
  kind: Px500Kind;
}

export function px500PhotoUrl(id: string): string {
  return `https://500px.com/photo/${id}`;
}

export function px500GroupUrl(id: string): string {
  return `https://500px.com/photo-group/${id}`;
}

export function parsePx500Url(raw: string): Px500Link | null {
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
  if (!HOSTS.has(url.hostname.toLowerCase())) return null;
  const photo = PHOTO_PATH.exec(url.pathname)?.[1];
  if (photo) return { id: photo, author: '', url: px500PhotoUrl(photo), kind: ALL_DIGITS.test(photo) ? 'legacy' : 'photo' };
  const group = GROUP_PATH.exec(url.pathname)?.[1];
  return group ? { id: group, author: '', url: px500GroupUrl(group), kind: 'group' } : null;
}
