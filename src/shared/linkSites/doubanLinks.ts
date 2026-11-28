/*
 * Douban post links, four kinds whose ids count apart: a review (of a film, a book, an album or a
 * game), a topic (a group's, or a person's own), a note and a status. A link's `id` is the kind and the
 * number together (`topic-168258511`): the same number is another post under another kind.
 *
 * The app's share link (`/doubanapp/dispatch`) carries the post's own path, so it is read without
 * opening it. Films, books, albums, people, groups, lists, photo albums and searches are not posts:
 * such a link reaches the agent like any other. Query parameters are dropped.
 */

export type DoubanKind = 'review' | 'topic' | 'note' | 'status';

/** The desktop and phone sites, which show every kind; the subject sites show reviews alone. */
const MAIN_HOSTS = new Set(['douban.com', 'www.douban.com', 'm.douban.com']);
const SUBJECT_HOSTS = new Set(['movie.douban.com', 'book.douban.com', 'music.douban.com']);

const ID = '([1-9]\\d{0,14})';
const REVIEW_PATH = new RegExp(`^/(?:(movie|book|music|game)/)?review/${ID}/?$`);
const GROUP_TOPIC_PATH = new RegExp(`^/group/topic/${ID}/?$`);
const OWN_TOPIC_PATH = new RegExp(`^/topic/${ID}/?$`);
const NOTE_PATH = new RegExp(`^/note/${ID}/?$`);
/** An account is its number or its own address, which may hold a dot (`JO.`) but is no path step (`..`). */
const STATUS_PATH = new RegExp(`^/(?:people/((?!\\.{1,2}/)[\\w.-]{1,40})/)?status/${ID}/?$`);
const DISPATCH_PATH = /^\/doubanapp\/dispatch(\/.*)?$/;

export interface DoubanLink {
  id: string;
  kind: DoubanKind;
  /** The account a status link names, its number or its address; "" for every other kind. */
  author: string;
  url: string;
}

/** The number of the post under its kind: what the site's API takes. */
export function doubanPostNumber(link: Pick<DoubanLink, 'id' | 'kind'>): string {
  return link.id.slice(link.kind.length + 1);
}

function postLink(kind: DoubanKind, number: string, url: string, author = ''): DoubanLink {
  return { id: `${kind}-${number}`, kind, author, url };
}

/** A review's host: its subject's own, or `www.`, which shows a game's and sends any other's on. */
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
  // A status has no page without its account (404); the dispatch link leads to it.
  return postLink('status', number, author
    ? `https://www.douban.com/people/${author}/status/${number}/`
    : `https://www.douban.com/doubanapp/dispatch?uri=/status/${number}/`, author);
}

/** The post path an app share link carries: after `/dispatch`, or in its `uri`. */
function dispatchedPath(url: URL, rest: string): string {
  if (rest.length > 1) return rest;
  const uri = url.searchParams.get('uri') ?? '';
  return uri.startsWith('/') ? uri.split(/[?#]/, 1)[0] : '';
}

/**
 * A Douban post link; null for anything else. http(s) with no user, password or port; the scheme
 * may be left out, as every post row takes it.
 */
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
