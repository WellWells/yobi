/*
 * Tumblr post links: the site's own address (`www.tumblr.com/<blog>/<id>/<slug>`), the dashboard's
 * (`/blog/view/<blog>/<id>`, `/dashboard/blog/<blog>/<id>`) and the blog's subdomain (`<blog>.tumblr.com/post/<id>`).
 * A subdomain answers with a browser check, so every shape is rebuilt as the www address, which the
 * site names as canonical, before any request; the slug is not needed.
 *
 * Blogs, tags, searches, custom domains and short links (tmblr.co, at.tumblr.com) are not this
 * row's: such a link reaches the agent like any other.
 */

const WWW_HOSTS = new Set(['tumblr.com', 'www.tumblr.com']);

const BLOG = '[A-Za-z0-9][A-Za-z0-9-]{0,31}';
/** A post id: eighteen digits today; the oldest posts have far fewer. */
const POST_ID = '\\d{5,20}';

const WWW_PATHS = [
  new RegExp(`^/(${BLOG})/(${POST_ID})(?:/|$)`),
  new RegExp(`^/(?:blog/view|dashboard/blog)/(${BLOG})/(${POST_ID})(?:/|$)`),
];
const SUBDOMAIN_PATH = new RegExp(`^/post/(${POST_ID})(?:/|$)`);
const SUBDOMAIN_HOST = new RegExp(`^(${BLOG})\\.tumblr\\.com$`);

/** The site's own first path segments, which a number may follow (`/tagged/2024`). */
const RESERVED_PATHS = new Set([
  'about', 'activity', 'api', 'archive', 'blog', 'communities', 'community', 'dashboard', 'docs', 'edit', 'embed',
  'explore', 'followers', 'following', 'help', 'inbox', 'jobs', 'likes', 'live', 'login', 'messages', 'new', 'policy',
  'post', 'posts', 'privacy', 'reblog', 'register', 'search', 'settings', 'share', 'shop', 'svc', 'tagged', 'trending',
  'tv', 'widgets',
]);
/** The site's own subdomains, which are no one's blog. */
const RESERVED_HOSTS = new Set(['www', 'api', 'assets', 'at', 'embed', 'media', 'px', 'static']);

export interface TumblrLink {
  id: string;
  /** The blog the link names, lower-case. */
  author: string;
  url: string;
}

/** A post's address on www, where the site shows it to a visitor. */
export function tumblrPostUrl(blog: string, id: string): string {
  return `https://www.tumblr.com/${blog}/${id}`;
}

/** Whether a host is the site's own, where the reader stays. */
export function isTumblrHost(host: string): boolean {
  return WWW_HOSTS.has(host.toLowerCase());
}

function tumblrLink(blog: string, id: string): TumblrLink {
  const author = blog.toLowerCase();
  return { id, author, url: tumblrPostUrl(author, id) };
}

/**
 * A Tumblr post link; null for anything else. http(s) with no user, password or port; the scheme
 * may be left out, as every post row takes it.
 */
export function parseTumblrUrl(raw: string): TumblrLink | null {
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
  if (isTumblrHost(url.hostname)) {
    for (const pattern of WWW_PATHS) {
      const found = pattern.exec(url.pathname);
      if (found && !RESERVED_PATHS.has(found[1].toLowerCase())) return tumblrLink(found[1], found[2]);
    }
    return null;
  }
  const blog = SUBDOMAIN_HOST.exec(url.hostname)?.[1];
  const id = SUBDOMAIN_PATH.exec(url.pathname)?.[1];
  return blog && id && !RESERVED_HOSTS.has(blog) ? tumblrLink(blog, id) : null;
}
