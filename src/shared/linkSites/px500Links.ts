/*
 * 500px post links: a photo (`500px.com/photo/<id>[/<slug>]`) and a photo group, the site's album
 * (`/photo-group/<id>`). A photo's id is the site's own letters and digits, or the number links had
 * before 2026, which the site still resolves. A group and a photo may share one id: the kind of
 * link is part of what it names.
 *
 * Profiles, galleries, quests, videos and every other page are not this row's: such a link reaches
 * the agent like any other. Slug and query are dropped and the link is rebuilt from its id.
 */

const HOSTS = new Set(['500px.com', 'www.500px.com']);

/** The number a photo had before 2026, still in every older link. */
const LEGACY_ID = '\\d{1,12}';
/** Ten or eleven letters and digits in every id seen; never digits alone, which is a legacy id. */
const NODE_ID = '(?=\\d*[A-Za-z])[A-Za-z0-9]{8,20}';

const PHOTO_PATH = new RegExp(`^/photo/(${LEGACY_ID}|${NODE_ID})(?:/.*)?$`);
const GROUP_PATH = new RegExp(`^/photo-group/(${NODE_ID})/?$`);
const ALL_DIGITS = /^\d+$/;

export type Px500Kind = 'photo' | 'legacy' | 'group';

export interface Px500Link {
  id: string;
  /** "": a link names no account. */
  author: string;
  url: string;
  /** `legacy` is a photo by its old number. */
  kind: Px500Kind;
}

export function px500PhotoUrl(id: string): string {
  return `https://500px.com/photo/${id}`;
}

export function px500GroupUrl(id: string): string {
  return `https://500px.com/photo-group/${id}`;
}

/**
 * A 500px photo or photo group link; null for anything else. http(s) with no user, password or
 * port; the scheme may be left out, as every post row takes it.
 */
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
