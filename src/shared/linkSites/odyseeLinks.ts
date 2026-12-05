const HOSTS = new Set(['odysee.com', 'www.odysee.com', 'lbry.tv', 'www.lbry.tv', 'open.lbry.com']);

const NOT_IN_NAME = /[\s\p{Cc}\p{Cs}=&#:$@%?;/\\"<>{}|^~`[\]]/u;
const MAX_NAME_CHARS = 255;
const CLAIM_ID = /^[0-9a-f]{1,40}$/i;

export interface OdyseeLink {
  id: string;
  author: string;
  url: string;
}

interface ClaimRef {
  name: string;
  id: string;
}

export function isOdyseeHost(host: string): boolean {
  return HOSTS.has(host.toLowerCase());
}

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return '';
  }
}

function claimRef(text: string): ClaimRef | null {
  const colon = text.indexOf(':');
  const name = colon < 0 ? text : text.slice(0, colon);
  const id = colon < 0 ? '' : text.slice(colon + 1).toLowerCase();
  if (!name || name.length > MAX_NAME_CHARS || NOT_IN_NAME.test(name)) return null;
  if (colon >= 0 && !CLAIM_ID.test(id)) return null;
  return { name, id };
}

function encodeName(name: string): string {
  return encodeURIComponent(name).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function withId({ name, id }: ClaimRef, encode: (name: string) => string): string {
  return `${encode(name)}${id ? `:${id}` : ''}`;
}

function postPath(pathname: string): { channel: ClaimRef | null; claim: ClaimRef } | null {
  const page = /^\/(?:\$|%24)\/(?:embed|download)\/(.+)$/i.exec(pathname);
  const segments = (page ? page[1].replace(/%2f/gi, '/') : pathname.slice(1)).replace(/\/$/, '').split('/').map(decoded);
  if (segments.length === 2 && segments[0].startsWith('@')) {
    const channel = claimRef(segments[0].slice(1));
    const claim = claimRef(segments[1]);
    return channel && claim ? { channel, claim } : null;
  }
  if (page && segments.length === 2 && CLAIM_ID.test(segments[1])) {
    const claim = claimRef(segments[0]);
    return claim && !claim.id ? { channel: null, claim: { name: claim.name, id: segments[1].toLowerCase() } } : null;
  }
  if (segments.length !== 1) return null;
  const claim = claimRef(segments[0]);
  return claim?.id ? { channel: null, claim } : null;
}

function pathOf(raw: string): ReturnType<typeof postPath> {
  const trimmed = raw.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port || !isOdyseeHost(url.hostname)) return null;
  return postPath(url.pathname);
}

export function parseOdyseeUrl(raw: string): OdyseeLink | null {
  const path = pathOf(raw);
  if (!path) return null;
  const { channel, claim } = path;
  const segments = [...(channel ? [`@${withId(channel, encodeName)}`] : []), withId(claim, encodeName)];
  return {
    id: withId(claim, (name) => name),
    author: channel?.name ?? '',
    url: `https://odysee.com/${segments.join('/')}`,
  };
}

export function odyseeClaimUri(link: string): string | null {
  const path = pathOf(link);
  if (!path) return null;
  const { channel, claim } = path;
  return `lbry://${channel ? `@${withId(channel, (name) => name)}/` : ''}${withId(claim, (name) => name)}`;
}

export function odyseeWebUrl(uri: string): string | null {
  const found = /^lbry:\/\/(.+)$/i.exec(uri.trim());
  if (!found) return null;
  const segments = found[1].split('/').map((segment) => {
    const at = segment.startsWith('@') ? '@' : '';
    const ref = claimRef(segment.slice(at.length).replace('#', ':'));
    return ref ? `${at}${withId(ref, encodeName)}` : null;
  });
  if (segments.length > 2 || segments.some((segment) => segment === null)) return null;
  return `https://odysee.com/${segments.join('/')}`;
}
