const POST_HOSTS = new Set(['reddit.com', 'www.reddit.com', 'm.reddit.com', 'old.reddit.com', 'new.reddit.com', 'np.reddit.com', 'sh.reddit.com']);
const SHORT_HOST = 'redd.it';
const VIDEO_HOST = 'v.redd.it';

const ID = '[a-z0-9]{4,10}';
const NAME = '[A-Za-z0-9_-]{2,30}';
const CODE = '[A-Za-z0-9]{6,16}';
const VIDEO_ID = '[a-z0-9]{8,20}';

const COMMENTS_PATH = new RegExp(`^/(?:(?:r|user|u)/${NAME}/)?comments/(${ID})(?:/[^/]*(?:/[a-z0-9]+)?)?/?$`, 'i');
const GALLERY_PATH = new RegExp(`^/gallery/(${ID})/?$`, 'i');
const SHARE_PATH = new RegExp(`^/r/(${NAME})/s/(${CODE})/?$`);
const SHORT_PATH = new RegExp(`^/(${ID})/?$`, 'i');
const VIDEO_PATH = new RegExp(`^/(${VIDEO_ID})/?$`, 'i');
const VIDEO_PAGE_PATH = new RegExp(`^/video/(${VIDEO_ID})/?$`, 'i');

export type RedditLink =
  | { kind: 'post'; id: string; author: ''; url: string }
  | { kind: 'short'; id: string; author: ''; url: string };

export function isRedditHost(host: string): boolean {
  return /(?:^|\.)reddit\.com$/i.test(host);
}

export function redditPostUrl(id: string): string {
  return `https://www.reddit.com/comments/${id.toLowerCase()}/`;
}

function post(id: string): RedditLink {
  return { kind: 'post', id: id.toLowerCase(), author: '', url: redditPostUrl(id) };
}

function video(id: string): RedditLink {
  const lower = id.toLowerCase();
  return { kind: 'short', id: lower, author: '', url: `https://www.reddit.com/video/${lower}` };
}

export function parseRedditUrl(raw: string): RedditLink | null {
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
  const host = url.hostname.toLowerCase();
  if (host === SHORT_HOST) {
    const id = SHORT_PATH.exec(url.pathname)?.[1];
    return id ? post(id) : null;
  }
  if (host === VIDEO_HOST) {
    const id = VIDEO_PATH.exec(url.pathname)?.[1];
    return id ? video(id) : null;
  }
  if (!POST_HOSTS.has(host)) return null;
  const videoId = VIDEO_PAGE_PATH.exec(url.pathname)?.[1];
  if (videoId) return video(videoId);
  const share = SHARE_PATH.exec(url.pathname);
  if (share) return { kind: 'short', id: share[2], author: '', url: `https://www.reddit.com/r/${share[1]}/s/${share[2]}` };
  const id = COMMENTS_PATH.exec(url.pathname)?.[1] ?? GALLERY_PATH.exec(url.pathname)?.[1];
  return id ? post(id) : null;
}

export function parseResolvedRedditUrl(location: string): Extract<RedditLink, { kind: 'post' }> | null {
  const link = parseRedditUrl(location);
  return link?.kind === 'post' ? link : null;
}
