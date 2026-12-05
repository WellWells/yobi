const THREADS_HOSTS = new Set(['threads.com', 'www.threads.com', 'threads.net', 'www.threads.net']);

const USERNAME = '[A-Za-z0-9._]{1,30}';
const CODE = '[A-Za-z0-9_-]{4,40}';

const POST_PATH = new RegExp(`^/@(${USERNAME})/post/(${CODE})(?:/|$)`);
const SHORT_PATH = new RegExp(`^/t/(${CODE})(?:/|$)`);
const SHARE_PATH = new RegExp(`^/share/(${CODE})(?:/|$)`);

const THREADS_MIRROR_HOSTS: ReadonlySet<string> = new Set(['fixthreads.net', 'www.fixthreads.net']);

export const THREADS_HOST_HINT = /(?:^|[./])(?:threads\.(?:com|net)|fixthreads\.net)\//i;

export function isThreadsHost(host: string): boolean {
  return THREADS_HOSTS.has(host.toLowerCase());
}

export interface ThreadsPostRef {
  url: string;
  id: string;
  author: string;
}

export function parseThreadsPostUrl(raw: string): ThreadsPostRef | null {
  const trimmed = raw.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.username || url.password || url.port) return null;
  const mirror = THREADS_MIRROR_HOSTS.has(url.hostname.toLowerCase());
  if (!mirror && !isThreadsHost(url.hostname)) return null;
  const post = POST_PATH.exec(url.pathname);
  if (post) return { url: `https://www.threads.com/@${post[1]}/post/${post[2]}`, id: post[2], author: post[1] };
  if (mirror) return null;
  const short = SHORT_PATH.exec(url.pathname);
  if (short) return { url: `https://www.threads.com/t/${short[1]}`, id: short[1], author: '' };
  const share = SHARE_PATH.exec(url.pathname);
  if (share) return { url: `https://www.threads.com/share/${share[1]}/`, id: share[1], author: '' };
  return null;
}

export function threadsPostLink(author: string, code: string): string {
  return `https://www.threads.com/@${author}/post/${code}`;
}
