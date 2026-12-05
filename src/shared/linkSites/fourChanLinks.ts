const HOSTS = new Set(['boards.4chan.org', 'boards.4channel.org']);

export const FOURCHAN_BOARDS: ReadonlySet<string> = new Set([
  '3', 'a', 'adv', 'an', 'biz', 'cgl', 'ck', 'co', 'diy', 'fa', 'fit', 'g', 'gd', 'his', 'int', 'jp',
  'k', 'lgbt', 'lit', 'm', 'mlp', 'mu', 'n', 'news', 'o', 'out', 'p', 'po', 'pw', 'qst', 'sci', 'sp',
  'tg', 'toy', 'trv', 'tv', 'v', 'vg', 'vm', 'vmg', 'vp', 'vr', 'vrpg', 'vst', 'vt', 'x',
]);

const THREAD_PATH = /^\/([a-z0-9]{1,5})\/thread\/([1-9]\d{0,11})(?:\/[^/]*)?\/?$/;
const REPLY_ANCHOR = /^#[pq]([1-9]\d{0,11})$/;

export interface FourChanLink {
  id: string;
  author: string;
  url: string;
  board: string;
  thread: string;
  reply: string;
}

export function fourChanUrl(board: string, thread: string, reply = ''): string {
  return `https://boards.4chan.org/${board}/thread/${thread}${reply ? `#p${reply}` : ''}`;
}

export function parseFourChanUrl(raw: string): FourChanLink | null {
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
  if (!HOSTS.has(url.hostname)) return null;
  const found = THREAD_PATH.exec(url.pathname);
  if (!found || !FOURCHAN_BOARDS.has(found[1])) return null;
  const [, board, thread] = found;
  const anchor = REPLY_ANCHOR.exec(url.hash)?.[1] ?? '';
  const reply = anchor === thread ? '' : anchor;
  return { id: `${board}-${thread}`, author: '', url: fourChanUrl(board, thread, reply), board, thread, reply };
}
