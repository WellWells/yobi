/*
 * Snapchat Spotlight links: the canonical `snapchat.com/@<account>/spotlight/<id>`, the short
 * `snapchat.com/spotlight/<id>`, the embed page of either, the two older ways to write the account
 * (`/add/<account>/…`, `/p/<profile id>/…`), and the links of the older site (`story.snapchat.com`),
 * which still lead to the same video. The id alone names the video, so the link is rebuilt from its
 * parts and its query dropped.
 *
 * Accounts, stories, lenses, the Spotlight feed, topics and the `/t/<code>` short links are not this
 * row's: such a link reaches the agent like any other.
 */

const HOSTS = new Set(['snapchat.com', 'www.snapchat.com']);

/** The older site: it only redirects to the site of today. */
const OLD_HOST = 'story.snapchat.com';

/** A Spotlight id is some sixty URL-safe characters (`W7_…`). */
const ID = '([A-Za-z0-9_-]{20,120})';
const ACCOUNT = '([A-Za-z0-9][A-Za-z0-9._-]{0,29})';
const SPOTLIGHT_PATH = new RegExp(`^/(?:(?:@|add/)${ACCOUNT}/)?spotlight/${ID}(?:/embed)?/?$`);
const PROFILE_PATH = new RegExp(`^/p/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/spotlight/${ID}/?$`, 'i');
const OLD_PATH = new RegExp(`^/(?:@${ACCOUNT}/spotlight|spotlight|o)/${ID}/?$`);
const ACCOUNT_NAME = new RegExp(`^${ACCOUNT}$`);

export interface SnapchatLink {
  id: string;
  /** The account the link names, without the "@"; "" when it names none. */
  author: string;
  url: string;
}

/** A Spotlight video's link, with its account when that is known (and is one: a page may name anything). */
export function snapchatSpotlightUrl(id: string, account = ''): string {
  return `https://www.snapchat.com/${ACCOUNT_NAME.test(account) ? `@${account}/` : ''}spotlight/${id}`;
}

/** Whether a host is Snapchat's own site, which a read stays on. */
export function isSnapchatHost(host: string): boolean {
  return HOSTS.has(host.toLowerCase());
}

/**
 * A Spotlight link; null for anything else. http(s) with no user, password or port; the scheme may
 * be left out, as every post row takes it.
 */
export function parseSnapchatUrl(raw: string): SnapchatLink | null {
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
  const { hostname, pathname } = url;
  const named = hostname === OLD_HOST ? OLD_PATH.exec(pathname) : isSnapchatHost(hostname) ? SPOTLIGHT_PATH.exec(pathname) : null;
  const id = named?.[2] ?? (isSnapchatHost(hostname) ? PROFILE_PATH.exec(pathname)?.[1] : undefined);
  if (!id) return null;
  const author = named?.[1] ?? '';
  return { id, author, url: snapchatSpotlightUrl(id, author) };
}
