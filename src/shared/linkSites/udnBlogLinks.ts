const HOST = 'blog.udn.com';
const BLOG_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
const SITE_PATHS = new Set(['blog', 'article', 'manage', 'community', 'rank']);
const POST_PATH = /^\/([^/]+)\/(\d{1,15})\/?$/;
const OLD_PATH = '/article/article.jsp';
const NUMBER = /^\d{1,15}$/;

export interface UdnBlogLink {
  id: string;
  author: string;
  url: string;
  blog: string;
  number: string;
}

function linkOf(blog: string, number: string): UdnBlogLink | null {
  if (!BLOG_NAME.test(blog) || SITE_PATHS.has(blog.toLowerCase()) || !NUMBER.test(number)) return null;
  return { id: `${blog}-${number}`, author: blog, url: `https://${HOST}/${blog}/${number}`, blog, number };
}

export function parseUdnBlogUrl(raw: string): UdnBlogLink | null {
  const trimmed = raw.trim();
  if (!/blog\.udn\.com\//i.test(trimmed)) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port || url.hostname !== HOST) return null;
  if (url.pathname === OLD_PATH) return linkOf(url.searchParams.get('uid') ?? '', url.searchParams.get('f_ART_ID') ?? '');
  const found = POST_PATH.exec(url.pathname);
  return found ? linkOf(found[1], found[2]) : null;
}
