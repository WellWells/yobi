const HOSTS = new Set(['dcard.tw', 'www.dcard.tw', 'm.dcard.tw']);

const NAME = '[A-Za-z0-9_.-]{1,40}';
const ID = '\\d{5,12}';

const FORUM_PATH = new RegExp(`^/f/(${NAME})/p/(${ID})(?:/b/\\d{1,6})?/?$`);
const PERSONA_PATH = new RegExp(`^/@(${NAME})/post/(${ID})(?:/b/\\d{1,6})?/?$`);

export interface DcardLink {
  kind: 'post';
  id: string;
  forum: string;
  author: string;
  url: string;
}

export function isDcardHost(host: string): boolean {
  return HOSTS.has(host.toLowerCase());
}

export function dcardPostUrl(id: string, forum: string, author = ''): string {
  return forum ? `https://www.dcard.tw/f/${forum}/p/${id}` : `https://www.dcard.tw/@${author}/post/${id}`;
}

export function parseDcardUrl(raw: string): DcardLink | null {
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
  if (!isDcardHost(url.hostname)) return null;
  const forum = FORUM_PATH.exec(url.pathname);
  if (forum) {
    const alias = forum[1].toLowerCase();
    return { kind: 'post', id: forum[2], forum: alias, author: '', url: dcardPostUrl(forum[2], alias) };
  }
  const persona = PERSONA_PATH.exec(url.pathname);
  if (persona) return { kind: 'post', id: persona[2], forum: '', author: persona[1], url: dcardPostUrl(persona[2], '', persona[1]) };
  return null;
}
