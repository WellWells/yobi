/*
 * Truth Social post links: the share link (`truthsocial.com/@<account>/posts/<id>`), the address its
 * API names a post by (`/@<account>/<id>`) and the federation address its own quotes write
 * (`/users/<account>/statuses/<id>`). A post's id is its eighteen-digit number, which the post API
 * takes alone.
 *
 * Accounts, groups, searches and every other page are not this row's: such a link reaches the agent
 * like any other. Query parameters are dropped and the link is rebuilt from its id.
 */

const HOSTS = new Set(['truthsocial.com', 'www.truthsocial.com']);

/** An account name: letters, digits and underscores. */
const ACCOUNT = '[A-Za-z0-9_]{1,30}';
/** A post id: eighteen digits today; the first posts (2022) had fewer. */
const POST_ID = '\\d{15,20}';

const POST_PATHS = [
  new RegExp(`^/@(${ACCOUNT})/posts/(${POST_ID})/?$`),
  new RegExp(`^/@(${ACCOUNT})/(${POST_ID})/?$`),
  new RegExp(`^/users/(${ACCOUNT})/statuses/(${POST_ID})/?$`),
];

export interface TruthSocialLink {
  id: string;
  /** The account the link names, without the "@". */
  author: string;
  url: string;
}

/** A post's link as the site's share button writes it. */
export function truthSocialPostUrl(id: string, account: string): string {
  return `https://truthsocial.com/@${account}/posts/${id}`;
}

/** Whether a host is Truth Social's own site. */
export function isTruthSocialHost(host: string): boolean {
  return HOSTS.has(host.toLowerCase());
}

/**
 * A Truth Social post link; null for anything else. http(s) with no user, password or port; the
 * scheme may be left out, as every post row takes it.
 */
export function parseTruthSocialUrl(raw: string): TruthSocialLink | null {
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
  if (!isTruthSocialHost(url.hostname)) return null;
  for (const pattern of POST_PATHS) {
    const found = pattern.exec(url.pathname);
    if (found) return { id: found[2], author: found[1], url: truthSocialPostUrl(found[2], found[1]) };
  }
  return null;
}
