const SUFFIX = '.pixnet.net';
const SITE_HOSTS = new Set(['www', 'm', 'emma', 'panel', 'api', 'static', 'events', 'styleme', 'appmarket', 'help']);
const BLOG_NAME = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const NEW_PATH = /^\/blog\/posts\/(\d{1,20})\/?$/;
const OLD_PATH = /^\/blog\/post\/(\d{1,20})(?:-[^/]*)?\/?$/;

export interface PixnetLink {
  id: string;
  author: string;
  url: string;
  blog: string;
  number: string;
}

export function parsePixnetUrl(raw: string): PixnetLink | null {
  const trimmed = raw.trim();
  if (!/\.pixnet\.net\//i.test(trimmed)) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname;
  if (!host.endsWith(SUFFIX)) return null;
  const blog = host.slice(0, -SUFFIX.length);
  if (!BLOG_NAME.test(blog) || SITE_HOSTS.has(blog)) return null;
  const newer = NEW_PATH.exec(url.pathname);
  const older = newer ? null : OLD_PATH.exec(url.pathname);
  const number = newer?.[1] ?? older?.[1];
  if (!number) return null;
  const path = newer ? `/blog/posts/${number}` : `/blog/post/${number}`;
  return { id: `${blog}-${number}`, author: blog, url: `https://${host}${path}`, blog, number };
}

export function isPixnetBlogHost(host: string): boolean {
  const lower = host.toLowerCase();
  if (!lower.endsWith(SUFFIX)) return false;
  const blog = lower.slice(0, -SUFFIX.length);
  return BLOG_NAME.test(blog) && !SITE_HOSTS.has(blog);
}
