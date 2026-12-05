const HOSTS = new Set(['hackmd.io', 'www.hackmd.io']);
const NOTE_ID = /^[A-Za-z0-9_-]{7,22}$/;
const OWNER = /^@[A-Za-z0-9_.-]{1,64}$/;
const PERMALINK = /^[^/\s]{1,200}$/;

export interface HackmdLink {
  id: string;
  author: string;
  url: string;
}

function decoded(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}

function notePath(parts: readonly string[], inner: boolean): HackmdLink | null {
  const [first, second, third, ...rest] = parts;
  if (rest.length > 0 || !first) return null;
  if (!second) return NOTE_ID.test(first) && /[A-Z0-9]/.test(first) ? link([first], '') : null;
  if ((first === 's' || first === 'p') && !third && PERMALINK.test(second)) return link([first, second], '');
  if (OWNER.test(first) && !third && PERMALINK.test(second)) return link([first, second], first.slice(1));
  if (!inner && third && (first === 'c' || OWNER.test(first)) && third.startsWith('/')) {
    return notePath(third.slice(1).split('/'), true);
  }
  return null;
}

function link(parts: readonly string[], author: string): HackmdLink {
  return { id: parts.join('/'), author, url: `https://hackmd.io/${parts.map((part) => encodeURIComponent(part).replace(/%40/g, '@')).join('/')}` };
}

export function parseHackmdUrl(raw: string): HackmdLink | null {
  const trimmed = raw.trim();
  if (!/^(?:https?:\/\/)?(?:www\.)?hackmd\.io\//i.test(trimmed)) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port || !HOSTS.has(url.hostname)) return null;
  const parts = url.pathname.replace(/\/+$/, '').split('/').slice(1).map(decoded);
  if (parts.some((part) => part === null || part === '')) return null;
  return notePath(parts as string[], false);
}

export function isHackmdHost(host: string): boolean {
  return HOSTS.has(host.toLowerCase());
}
