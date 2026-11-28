/*
 * Bluesky post links: `bsky.app/profile/<actor>/post/<key>`, the one address the app shares. The
 * actor is a handle (any domain name) or a DID; with the key it names the post to the public API.
 *
 * Profiles, feeds, lists, starter packs, searches, a post's "liked by" pages, `go.bsky.app` (a
 * redirector) and the embed mirrors are not this row's. The link is rebuilt from its parts.
 */

const HOSTS = new Set(['bsky.app', 'www.bsky.app', 'staging.bsky.app']);

const POST_PATH = /^\/profile\/([^/]+)\/post\/([^/]+)\/?$/;
/** A domain name as AT Protocol takes one; the API answers any other with the 400 of a malformed request. */
const HANDLE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const DID = /^did:(?:plc:[a-z2-7]{24}|web:[a-z0-9-]+(?:\.[a-z0-9-]+)+)$/;
/**
 * An AT Protocol record key: thirteen characters today, any of these allowed. A last "." or ":" is
 * the punctuation of the sentence the link is in.
 */
const RECORD_KEY = /^[A-Za-z0-9._~:-]{0,63}[A-Za-z0-9_-]$/;

export interface BlueskyLink {
  id: string;
  /** The account the link names: a handle in lower case, or a DID. */
  author: string;
  url: string;
}

/** A post's link as the app shares it. */
export function blueskyPostUrl(actor: string, key: string): string {
  return `https://bsky.app/profile/${actor}/post/${key}`;
}

function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return '';
  }
}

/**
 * A Bluesky post link; null for anything else. http(s) with no user, password or port; the scheme
 * may be left out, as every post row takes it.
 */
export function parseBlueskyUrl(raw: string): BlueskyLink | null {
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
  if (!HOSTS.has(url.hostname)) return null;
  const found = POST_PATH.exec(url.pathname);
  if (!found) return null;
  const actor = decoded(found[1]);
  const id = found[2];
  if (!RECORD_KEY.test(id)) return null;
  const author = DID.test(actor) ? actor : HANDLE.test(actor) ? actor.toLowerCase() : '';
  return author ? { id, author, url: blueskyPostUrl(author, id) } : null;
}
