export type DoubanKind = 'review' | 'topic' | 'note' | 'status';

const MAIN_HOSTS = new Set(['douban.com', 'www.douban.com', 'm.douban.com']);
const SUBJECT_HOSTS = new Set(['movie.douban.com', 'book.douban.com', 'music.douban.com']);

const ID = '([1-9]\\d{0,14})';
const REVIEW_PATH = new RegExp(`^/(?:(movie|book|music|game)/)?review/${ID}/?$`);
const GROUP_TOPIC_PATH = new RegExp(`^/group/topic/${ID}/?$`);
const OWN_TOPIC_PATH = new RegExp(`^/topic/${ID}/?$`);
const NOTE_PATH = new RegExp(`^/note/${ID}/?$`);
const STATUS_PATH = new RegExp(`^/(?:people/((?!\\.{1,2}/)[\\w.-]{1,40})/)?status/${ID}/?$`);
const DISPATCH_PATH = /^\/doubanapp\/dispatch(\/.*)?$/;

export interface DoubanLink {
  id: string;
  kind: DoubanKind;
  author: string;
  url: string;
}

export function doubanPostNumber(link: Pick<DoubanLink, 'id' | 'kind'>): string {
  return link.id.slice(link.kind.length + 1);
}

function postLink(kind: DoubanKind, number: string, url: string, author = ''): DoubanLink {
  return { id: `${kind}-${number}`, kind, author, url };
}

function reviewHost(host: string, subject = ''): string {
  if (SUBJECT_HOSTS.has(host)) return host;
  const own = `${subject}.douban.com`;
  return SUBJECT_HOSTS.has(own) ? own : 'www.douban.com';
}

function parsePath(host: string, path: string): DoubanLink | null {
  const review = REVIEW_PATH.exec(path);
  if (review) return postLink('review', review[2], `https://${reviewHost(host, review[1])}/review/${review[2]}/`);
  if (!MAIN_HOSTS.has(host)) return null;
  const groupTopic = GROUP_TOPIC_PATH.exec(path);
  if (groupTopic) return postLink('topic', groupTopic[1], `https://www.douban.com/group/topic/${groupTopic[1]}/`);
  const ownTopic = OWN_TOPIC_PATH.exec(path);
  if (ownTopic) return postLink('topic', ownTopic[1], `https://www.douban.com/topic/${ownTopic[1]}/`);
  const note = NOTE_PATH.exec(path);
  if (note) return postLink('note', note[1], `https://www.douban.com/note/${note[1]}/`);
  const status = STATUS_PATH.exec(path);
  if (!status) return null;
  const [, author = '', number] = status;
  return postLink('status', number, author
    ? `https://www.douban.com/people/${author}/status/${number}/`
    : `https://www.douban.com/doubanapp/dispatch?uri=/status/${number}/`, author);
}

function dispatchedPath(url: URL, rest: string): string {
  if (rest.length > 1) return rest;
  const uri = url.searchParams.get('uri') ?? '';
  return uri.startsWith('/') ? uri.split(/[?#]/, 1)[0] : '';
}

export function parseDoubanUrl(raw: string): DoubanLink | null {
  const trimmed = raw.trim();
  if (!/(?:^|[./])douban\.com\//i.test(trimmed)) return null;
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
  if (!MAIN_HOSTS.has(host) && !SUBJECT_HOSTS.has(host)) return null;
  const dispatched = MAIN_HOSTS.has(host) ? DISPATCH_PATH.exec(url.pathname) : null;
  return parsePath(host, dispatched ? dispatchedPath(url, dispatched[1] ?? '') : url.pathname);
}
