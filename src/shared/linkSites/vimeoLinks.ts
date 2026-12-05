export interface VimeoLink {
  id: string;
  hash: string;
  url: string;
}

const SITE_HOSTS = new Set(['vimeo.com', 'www.vimeo.com']);
const PLAYER_HOST = 'player.vimeo.com';

const ID = /^\d{1,12}$/;
const HASH = /^[\da-f]{10}$/i;

const SITE_PATHS: readonly RegExp[] = [
  /^\/(\d{1,12})(?:\/([\da-f]{10}))?\/?$/i,
  /^\/channels\/[\w-]+\/(\d{1,12})\/?$/i,
  /^\/groups\/[\w-]+\/videos\/(\d{1,12})\/?$/i,
  /^\/(?:showcase|album)\/\d{1,12}\/video\/(\d{1,12})\/?$/i,
];
const PLAYER_PATH = /^\/video\/(\d{1,12})\/?$/;

export function isVimeoHost(host: string): boolean {
  const h = host.toLowerCase();
  return h === 'vimeo.com' || h.endsWith('.vimeo.com');
}

export function vimeoVideoUrl(id: string, hash = ''): string {
  return `https://vimeo.com/${id}${hash ? `/${hash}` : ''}`;
}

export function vimeoPlayerUrl(id: string, hash = ''): string {
  return `https://player.vimeo.com/video/${id}${hash ? `?h=${hash}` : ''}`;
}

function link(id: string, rawHash: string | undefined): VimeoLink | null {
  if (!ID.test(id)) return null;
  const hash = rawHash && HASH.test(rawHash) ? rawHash.toLowerCase() : '';
  return { id, hash, url: vimeoVideoUrl(id, hash) };
}

const SHOWCASE_PATH = /^\/(showcase|album)\/(\d{1,12})\/?$/i;

function showcaseVideo(url: URL): VimeoLink | null {
  const id = url.searchParams.get('video');
  return id && SHOWCASE_PATH.test(url.pathname) ? link(id, undefined) : null;
}

export function parseVimeoListUrl(text: string): { id: string; url: string } | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  if (!SITE_HOSTS.has(url.hostname.toLowerCase())) return null;
  const found = SHOWCASE_PATH.exec(url.pathname);
  if (!found || showcaseVideo(url)) return null;
  return { id: found[2], url: `https://vimeo.com/${found[1].toLowerCase()}/${found[2]}` };
}

export function parseVimeoUrl(text: string): VimeoLink | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (host === PLAYER_HOST) {
    const id = PLAYER_PATH.exec(url.pathname)?.[1];
    return id ? link(id, url.searchParams.get('h') ?? undefined) : null;
  }
  if (!SITE_HOSTS.has(host)) return null;
  for (const pattern of SITE_PATHS) {
    const found = pattern.exec(url.pathname);
    if (found) return link(found[1], found[2]);
  }
  return showcaseVideo(url);
}
