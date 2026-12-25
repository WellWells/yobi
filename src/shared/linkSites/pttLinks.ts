const BOARD = '[A-Za-z0-9][A-Za-z0-9_-]{0,19}';
const ARTICLE = '[MG]\\.\\d{9,10}\\.A\\.[0-9A-Fa-f]{3}';

const PTT_HOSTS = new Set(['ptt.cc', 'www.ptt.cc']);
const PTTWEB_HOSTS = new Set(['pttweb.cc', 'www.pttweb.cc']);
const MOPTT_HOSTS = new Set(['moptt.tw', 'www.moptt.tw']);
const BEPTT_HOST = 'bbs.beptt.tw';

const PTT_PATH = new RegExp(`^/bbs/(${BOARD})/(${ARTICLE})\\.html$`);
const PTTWEB_PATH = new RegExp(`^/bbs/(${BOARD})/(${ARTICLE})(?:\\.html)?/?$`);
const MOPTT_PATH = new RegExp(`^/p/(${BOARD})\\.(${ARTICLE})/?$`);
const BEPTT_PATH = new RegExp(`^/(${BOARD})/(${ARTICLE})(?:\\.html)?/?$`);
const OVER18_PATH = '/ask/over18';

export const PTT_HOST = 'www.ptt.cc';
export const PTTWEB_HOST = 'www.pttweb.cc';

export interface PttLink {
  board: string;
  id: string;
  url: string;
  author: '';
}

export function pttArticleUrl(board: string, id: string): string {
  return `https://${PTT_HOST}/bbs/${board}/${id}.html`;
}

export function pttwebArticleUrl(board: string, id: string): string {
  return `https://${PTTWEB_HOST}/bbs/${board}/${id}`;
}

function pathMatch({ hostname, pathname, searchParams }: URL): RegExpExecArray | null {
  const host = hostname.toLowerCase();
  if (PTT_HOSTS.has(host)) return PTT_PATH.exec(pathname === OVER18_PATH ? searchParams.get('from') ?? '' : pathname);
  if (PTTWEB_HOSTS.has(host)) return PTTWEB_PATH.exec(pathname);
  if (MOPTT_HOSTS.has(host)) return MOPTT_PATH.exec(pathname);
  if (host === BEPTT_HOST) return BEPTT_PATH.exec(pathname);
  return null;
}

export function parsePttUrl(raw: string): PttLink | null {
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
  const found = pathMatch(url);
  if (!found) return null;
  const [, board, id] = found;
  return { board, id, url: pttArticleUrl(board, id), author: '' };
}
