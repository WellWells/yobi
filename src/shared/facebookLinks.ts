const FACEBOOK_HOSTS = new Set([
  'facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com', 'mbasic.facebook.com',
  'touch.facebook.com', 'business.facebook.com', 'fb.com', 'www.fb.com', 'fb.watch', 'www.fb.watch',
]);

const NUMERIC = '\\d{5,25}';
const PFBID = 'pfbid0[A-Za-z0-9]{20,90}';
const POST_ID = `(?:${NUMERIC}|${PFBID})`;
const NAME = '[A-Za-z0-9.\\-_]{1,80}';
const SHARE_PATH = /^\/share\/(?:([a-z])\/)?([A-Za-z0-9_-]{4,40})\/?$/;
const FB_WATCH_PATH = /^\/([A-Za-z0-9_-]{4,40})\/?$/;
const REEL_PATH = new RegExp(`^/reels?/(${NUMERIC})(?:/|$)`);
const VIDEOS_PATH = new RegExp(`^/(${NAME})/videos/(?:[^/]+/)*?(${NUMERIC})/?$`);
const PHOTOS_PATH = new RegExp(`^/(${NAME})/photos/(?:[^/]+/)*?(${NUMERIC})/?$`);
const POSTS_PATH = new RegExp(`^/(${NAME})/posts/(${POST_ID})(?:/|$)`);
const SLUG_POSTS_PATH = new RegExp(`^/(${NAME})/posts/[^/]+/(${POST_ID})/?$`);
const OWNER_ID = /^\d{1,25}$/;
const GROUP_POST_PATH = new RegExp(`^/groups/(${NAME})/(?:posts|permalink)/(${NUMERIC})(?:/|$)`);
const STORIES_PATH = new RegExp(`^/stories/(${NUMERIC})(?:/([^/]{8,600}))?/?$`);
const STORY_CARD = /^[A-Za-z0-9+/=]{8,512}$/;

const RESERVED = new Set(['groups', 'share', 'watch', 'reel', 'reels', 'photo', 'photos', 'events', 'marketplace', 'gaming', 'stories', 'login', 'pages']);

export type FacebookLinkKind = 'reel' | 'video' | 'post' | 'photo' | 'share' | 'story';

export type FacebookStoryPick = '' | 'one' | 'all';

const STORY_PICK_PARAM = 'yobi';

export interface FacebookStoryRef {
  bucket: string;
  card: string;
  pick: FacebookStoryPick;
}

export interface FacebookRef {
  kind: FacebookLinkKind;
  url: string;
  id: string;
  author: string;
  story?: FacebookStoryRef;
}

export function isFacebookHost(host: string): boolean {
  return FACEBOOK_HOSTS.has(host.toLowerCase());
}

export function facebookHandleOf(url: string): string {
  const match = /^https:\/\/(?:www\.)?facebook\.com\/([A-Za-z0-9.]{2,80})\/?$/.exec(url);
  return match && !['profile.php', 'people'].includes(match[1]) ? match[1] : '';
}

export function facebookReelLink(id: string): string {
  return `https://www.facebook.com/reel/${id}/`;
}

export function facebookVideoLink(id: string): string {
  return `https://www.facebook.com/watch/?v=${id}`;
}

export function facebookPhotoLink(id: string, name = 'facebook'): string {
  return `https://www.facebook.com/${name}/photos/${id}/`;
}

export function facebookStoryLink(bucket: string, card: string, pick: FacebookStoryPick = ''): string {
  const segment = card ? `${card.replace(/\//g, '%2F').replace(/\+/g, '%2B')}/` : '';
  return `https://www.facebook.com/stories/${bucket}/${segment}${pick ? `?${STORY_PICK_PARAM}=${pick}` : ''}`;
}

function storyRef(bucket: string, rawCard: string, url: URL): FacebookRef | null {
  let card = '';
  if (rawCard) {
    try {
      card = decodeURIComponent(rawCard);
    } catch {
      return null;
    }
    if (!STORY_CARD.test(card)) return null;
  }
  const asked = url.searchParams.get(STORY_PICK_PARAM) ?? '';
  const pick: FacebookStoryPick = asked === 'all' ? 'all' : asked === 'one' && card ? 'one' : '';
  return {
    kind: 'story',
    url: facebookStoryLink(bucket, card, pick),
    id: card || bucket,
    author: '',
    story: { bucket, card, pick },
  };
}

function idParam(url: URL, name: string): string {
  const value = url.searchParams.get(name) ?? '';
  return new RegExp(`^${POST_ID}$`).test(value) ? value : '';
}

function videoRef(id: string, author = ''): FacebookRef {
  return { kind: 'video', url: facebookVideoLink(id), id, author };
}

function postRef(url: string, id: string, author: string): FacebookRef {
  return { kind: 'post', url, id, author };
}

function photoRef(id: string, author = ''): FacebookRef {
  return { kind: 'photo', url: facebookPhotoLink(id, author || undefined), id, author };
}

function readPath(url: URL): FacebookRef | null {
  const path = url.pathname;
  if (url.hostname.toLowerCase().replace(/^www\./, '') === 'fb.watch') {
    const code = FB_WATCH_PATH.exec(path)?.[1];
    return code ? { kind: 'share', url: `https://fb.watch/${code}/`, id: code, author: '' } : null;
  }
  const share = SHARE_PATH.exec(path);
  if (share) {
    const type = share[1] ? `${share[1]}/` : '';
    return { kind: 'share', url: `https://www.facebook.com/share/${type}${share[2]}/`, id: share[2], author: '' };
  }
  const reel = REEL_PATH.exec(path);
  if (reel) return { kind: 'reel', url: facebookReelLink(reel[1]), id: reel[1], author: '' };
  const stories = STORIES_PATH.exec(path);
  if (stories) return storyRef(stories[1], stories[2] ?? '', url);
  if (/^\/watch(?:\/live)?\/?$/.test(path) || path === '/video.php') {
    const id = url.searchParams.get('v') ?? '';
    return new RegExp(`^${NUMERIC}$`).test(id) ? videoRef(id) : null;
  }
  if (path === '/photo.php' || /^\/photo\/?$/.test(path)) {
    const id = url.searchParams.get('fbid') ?? '';
    return new RegExp(`^${NUMERIC}$`).test(id) ? photoRef(id) : null;
  }
  const video = VIDEOS_PATH.exec(path);
  if (video && !RESERVED.has(video[1].toLowerCase())) return videoRef(video[2], video[1]);
  const photo = PHOTOS_PATH.exec(path);
  if (photo && !RESERVED.has(photo[1].toLowerCase())) return photoRef(photo[2], photo[1]);
  const group = GROUP_POST_PATH.exec(path);
  if (group) return postRef(`https://www.facebook.com/groups/${group[1]}/posts/${group[2]}/`, group[2], '');
  if (/^\/(?:permalink|story)\.php\/?$/.test(path)) {
    const story = idParam(url, 'story_fbid');
    const owner = url.searchParams.get('id') ?? '';
    if (!story || !OWNER_ID.test(owner)) return null;
    return postRef(`https://www.facebook.com/${owner}/posts/${story}/`, story, '');
  }
  const post = POSTS_PATH.exec(path) ?? SLUG_POSTS_PATH.exec(path);
  if (post && !RESERVED.has(post[1].toLowerCase())) {
    return postRef(`https://www.facebook.com/${post[1]}/posts/${post[2]}/`, post[2], post[1]);
  }
  return null;
}

export function parseFacebookUrl(raw: string): FacebookRef | null {
  const trimmed = raw.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (!isFacebookHost(url.hostname) || url.username || url.password || url.port) return null;
  return readPath(url);
}
