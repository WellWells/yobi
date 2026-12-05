const HOSTS = new Set(['bsky.app', 'www.bsky.app', 'staging.bsky.app']);

const POST_PATH = /^\/profile\/([^/]+)\/post\/([^/]+)\/?$/;
const HANDLE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const DID = /^did:(?:plc:[a-z2-7]{24}|web:[a-z0-9-]+(?:\.[a-z0-9-]+)+)$/;
const RECORD_KEY = /^[A-Za-z0-9._~:-]{0,63}[A-Za-z0-9_-]$/;

export interface BlueskyLink {
  id: string;
  author: string;
  url: string;
}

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
