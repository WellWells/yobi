const INSTAGRAM_HOSTS = new Set(['instagram.com', 'www.instagram.com', 'm.instagram.com', 'instagr.am', 'www.instagr.am']);

const INSTAGRAM_MIRROR_HOSTS: ReadonlySet<string> = new Set(
  ['ddinstagram.com', 'eeinstagram.com', 'kkinstagram.com'].flatMap((host) => [host, `www.${host}`, `d.${host}`]),
);

export const INSTAGRAM_HOST_HINT = /(?:^|[./])(?:(?:dd|ee|kk)?instagram\.com|instagr\.am)\//i;

const USERNAME = '[A-Za-z0-9._]{1,30}';
const CODE = '[A-Za-z0-9_-]{5,60}';

const POST_PATH = new RegExp(`^/(?:(${USERNAME})/)?(p|reels?|tv)/(?!audio(?:/|$))(${CODE})(?:/|$)`);
const POST_SHARE_PATH = new RegExp(`^/share/(?:(p|reels?|tv)/)?(?!(?:p|reels?|tv)(?:/|$))(${CODE})(?:/|$)`);
const STORY_PATH = new RegExp(`^/stories/(${USERNAME})/(\\d{5,25})(?:/|$)`);
const STORIES_PATH = new RegExp(`^/stories/(${USERNAME})/?$`);
const HIGHLIGHT_PATH = /^\/stories\/highlights\/(\d{5,25})(?:\/|$)/;
const SHARE_PATH = /^\/s\/([A-Za-z0-9_-]{8,80}=*)(?:\/|$)/;
const PROFILE_PATH = new RegExp(`^/(${USERNAME})(?:/(?:(?:reels|tagged)/?)?)?$`);

const RESERVED = new Set([
  'p', 'reel', 'reels', 'tv', 'stories', 'explore', 'accounts', 's', 'direct', 'about', 'legal',
  'developer', 'web', 'privacy', 'terms', 'challenge', 'emails', 'api', 'static', 'oauth', 'session',
  'graphql', 'ajax', 'qr', 'nametag', 'create', 'topics', 'directory', 'download', 'lite', 'press',
  'share',
]);

export function isInstagramHost(host: string): boolean {
  return INSTAGRAM_HOSTS.has(host.toLowerCase());
}

export type InstagramLinkKind = 'post' | 'share' | 'story' | 'stories' | 'highlight' | 'profile';

export type InstagramStoryPick = 'one' | 'all';

const STORY_PICK_PARAM = 'yobi';

export interface InstagramRef {
  kind: InstagramLinkKind;
  url: string;
  id: string;
  author: string;
  pick?: InstagramStoryPick;
  item?: string;
}

const HIGHLIGHT_ITEM_PARAM = 'story_media_id';
const MEDIA_ID = /^\d{5,25}$/;

function decodeShareId(token: string): string {
  try {
    const text = atob(token.replace(/-/g, '+').replace(/_/g, '/'));
    return /^highlight:(\d{5,25})$/.exec(text)?.[1] ?? '';
  } catch {
    return '';
  }
}

export function instagramShareLink(token: string, kind = ''): string {
  return `https://www.instagram.com/share/${kind ? `${kind}/` : ''}${token}/`;
}

export function instagramPostLink(code: string, reel = false): string {
  return `https://www.instagram.com/${reel ? 'reel' : 'p'}/${code}/`;
}

function withPick(link: string, pick: InstagramStoryPick | undefined): string {
  return pick ? `${link}?${STORY_PICK_PARAM}=${pick}` : link;
}

export function instagramStoryLink(author: string, mediaId: string, pick?: InstagramStoryPick): string {
  return withPick(`https://www.instagram.com/stories/${author}/${mediaId}/`, pick);
}

export function instagramStoriesLink(author: string, pick?: 'all'): string {
  return withPick(`https://www.instagram.com/stories/${author}/`, pick);
}

export function instagramProfileLink(author: string, pick?: 'all'): string {
  return withPick(`https://www.instagram.com/${author}/`, pick);
}

export function instagramHighlightLink(id: string, pick?: InstagramStoryPick, item = ''): string {
  const link = `https://www.instagram.com/stories/highlights/${id}/`;
  if (pick !== 'one') return withPick(link, pick);
  return MEDIA_ID.test(item) ? `${link}?${HIGHLIGHT_ITEM_PARAM}=${item}&${STORY_PICK_PARAM}=one` : link;
}

function pickOf(url: URL, names: 'story' | 'set'): InstagramStoryPick | undefined {
  const asked = url.searchParams.get(STORY_PICK_PARAM);
  if (asked === 'all') return 'all';
  return asked === 'one' && names === 'story' ? 'one' : undefined;
}

function storyRef(
  kind: InstagramLinkKind, url: string, id: string, author: string, pick: InstagramStoryPick | undefined, item = '',
): InstagramRef {
  return { kind, url, id, author, ...(pick ? { pick } : {}), ...(pick === 'one' ? { item } : {}) };
}

export function parseInstagramUrl(raw: string): InstagramRef | null {
  const trimmed = raw.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.username || url.password || url.port) return null;
  if (isInstagramHost(url.hostname)) return parseInstagramPath(url);
  if (!INSTAGRAM_MIRROR_HOSTS.has(url.hostname.toLowerCase())) return null;
  const ref = parseInstagramPath(url);
  return ref?.kind === 'profile' ? null : ref;
}

function parseInstagramPath(url: URL): InstagramRef | null {
  const path = url.pathname;
  const highlight = HIGHLIGHT_PATH.exec(path);
  if (highlight) return highlightRef(highlight[1], url);
  const story = STORY_PATH.exec(path);
  if (story) {
    const pick = pickOf(url, 'story');
    return storyRef('story', instagramStoryLink(story[1], story[2], pick), story[2], story[1], pick, story[2]);
  }
  const stories = STORIES_PATH.exec(path);
  if (stories && !RESERVED.has(stories[1].toLowerCase())) {
    const pick = pickOf(url, 'set');
    return storyRef('stories', instagramStoriesLink(stories[1], pick === 'all' ? pick : undefined), stories[1], stories[1], pick);
  }
  const share = SHARE_PATH.exec(path);
  if (share) {
    const id = decodeShareId(share[1]);
    return id ? highlightRef(id, url) : null;
  }
  const postShare = POST_SHARE_PATH.exec(path);
  if (postShare) return { kind: 'share', url: instagramShareLink(postShare[2], postShare[1] ?? ''), id: postShare[2], author: '' };
  const post = POST_PATH.exec(path);
  if (post && !(post[1] && RESERVED.has(post[1].toLowerCase()))) {
    return { kind: 'post', url: instagramPostLink(post[3], post[2] !== 'p' && post[2] !== 'tv'), id: post[3], author: post[1] ?? '' };
  }
  const profile = PROFILE_PATH.exec(path);
  if (profile && !RESERVED.has(profile[1].toLowerCase())) {
    const pick = pickOf(url, 'set') === 'all' ? 'all' : undefined;
    return storyRef('profile', instagramProfileLink(profile[1], pick), profile[1], profile[1], pick);
  }
  return null;
}

function highlightRef(id: string, url: URL): InstagramRef {
  const item = url.searchParams.get(HIGHLIGHT_ITEM_PARAM) ?? '';
  const pick = pickOf(url, MEDIA_ID.test(item) ? 'story' : 'set');
  return storyRef('highlight', instagramHighlightLink(id, pick, item), id, '', pick, item);
}

const SHORTCODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function instagramMediaId(code: string): string {
  let id = 0n;
  for (const char of code.slice(0, 11)) {
    const digit = SHORTCODE_ALPHABET.indexOf(char);
    if (digit < 0) return '';
    id = id * 64n + BigInt(digit);
  }
  return id.toString();
}
