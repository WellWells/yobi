/*
 * 9GAG post links: `9gag.com/gag/<id>`, with or without the title after it (the old long form), on
 * the desktop or the mobile host. The id is case-sensitive (the API answers 404 for the same letters
 * in another case) and is all the post API takes.
 *
 * Accounts, tags, interests and every other page are not this row's: such a link reaches the agent
 * like any other. Query and fragment (a comment's anchor) are dropped.
 */

const HOSTS = new Set(['9gag.com', 'www.9gag.com', 'm.9gag.com']);

/** A post id: seven characters today, a plain number in the site's first years (`500` is of 2008). */
const POST_PATH = /^\/gag\/([A-Za-z0-9]{5,10}|\d{1,4})(?:\/[^/]+)?\/?$/;

export interface NineGagLink {
  id: string;
  /** A 9GAG link names no account: always "". */
  author: string;
  url: string;
}

/** A post's link as the site's share button writes it. */
export function nineGagPostUrl(id: string): string {
  return `https://9gag.com/gag/${id}`;
}

/** Whether a host is 9GAG's own site. */
export function isNineGagHost(host: string): boolean {
  return HOSTS.has(host.toLowerCase());
}

/**
 * A 9GAG post link; null for anything else. http(s) with no user, password or port; the scheme may
 * be left out, as every post row takes it.
 */
export function parseNineGagUrl(raw: string): NineGagLink | null {
  const trimmed = raw.trim();
  // URL drops tabs and line breaks and would read two words as one link.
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
