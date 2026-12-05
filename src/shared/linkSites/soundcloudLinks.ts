export type SoundcloudLink =
  | { kind: 'track'; id: string; artist: string; url: string }
  | { kind: 'set'; id: string; artist: string; url: string }
  | { kind: 'short'; id: string; artist: ''; url: string };

const SITE_HOSTS = new Set(['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com']);
const SHORT_HOST = 'on.soundcloud.com';

const NAME = /^[A-Za-z0-9_-]{1,100}$/;
const SECRET = /^s-[A-Za-z0-9]{1,40}$/;
const SHORT_CODE = /^[A-Za-z0-9]{4,32}$/;

const SITE_PAGES = new Set([
  'discover', 'charts', 'search', 'stream', 'feed', 'you', 'upload', 'settings', 'messages', 'notifications',
  'pages', 'terms-of-use', 'imprint', 'mobile', 'jobs', 'popular', 'tags', 'stations', 'people', 'groups',
  'home', 'login', 'signin', 'signup', 'logout', 'pro', 'creators', 'artists', 'go', 'premium', 'connect',
  'oauth', 'apps', 'help', 'press', 'legal', 'community-guidelines', 'playlists', 'tracks', 'sets', 'next',
]);

const ARTIST_TABS = new Set([
  'tracks', 'albums', 'sets', 'reposts', 'likes', 'followers', 'following', 'comments', 'popular-tracks',
  'spotlight', 'playlists', 'toptracks', 'stations',
]);

function canonical(parts: readonly string[]): string {
  return `https://soundcloud.com/${parts.join('/')}`;
}

function siteLink(parts: readonly string[]): SoundcloudLink | null {
  const [artist = '', second = '', third, fourth, extra] = parts;
  if (!NAME.test(artist) || SITE_PAGES.has(artist.toLowerCase()) || extra !== undefined) return null;
  const who = artist.toLowerCase();
  if (second.toLowerCase() === 'sets') {
    if (!third || !NAME.test(third) || (fourth !== undefined && !SECRET.test(fourth))) return null;
    const set = [who, 'sets', third.toLowerCase(), ...(fourth ? [fourth] : [])];
    return { kind: 'set', id: set.slice(0, 3).join('/'), artist: who, url: canonical(set) };
  }
  if (!NAME.test(second) || ARTIST_TABS.has(second.toLowerCase()) || fourth !== undefined) return null;
  if (third !== undefined && !SECRET.test(third)) return null;
  const track = [who, second.toLowerCase(), ...(third ? [third] : [])];
  return { kind: 'track', id: `${who}/${second.toLowerCase()}`, artist: who, url: canonical(track) };
}

export function parseSoundcloudUrl(text: string): SoundcloudLink | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);
  if (host === SHORT_HOST) {
    const code = parts.length === 1 ? parts[0] : '';
    return SHORT_CODE.test(code) ? { kind: 'short', id: code, artist: '', url: `https://${SHORT_HOST}/${code}` } : null;
  }
  return SITE_HOSTS.has(host) ? siteLink(parts) : null;
}

export function parseResolvedSoundcloudUrl(location: string): Exclude<SoundcloudLink, { kind: 'short' }> | null {
  const link = parseSoundcloudUrl(location);
  return link && link.kind !== 'short' ? link : null;
}
