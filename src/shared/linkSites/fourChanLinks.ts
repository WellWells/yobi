/*
 * 4chan thread links: `boards.4chan.org/<board>/thread/<no>` with or without its title slug, the
 * legacy `boards.4channel.org`, and `#p<no>` (or `#q<no>`) naming one reply. Thread numbers are per
 * board, so a post's id carries the board.
 *
 * Only a fixed list of worksafe boards is this row's. Catalogs, archives, media files and every
 * other board reach the agent like any other link. Query parameters are dropped and the link is
 * rebuilt from its numbers.
 */

const HOSTS = new Set(['boards.4chan.org', 'boards.4channel.org']);

/**
 * The boards the site marks worksafe (`ws_board` in its boards.json), without those that are only
 * pictures or clips, requests or small talk: c, cm, w, vip, wsg, wsr, xs.
 */
export const FOURCHAN_BOARDS: ReadonlySet<string> = new Set([
  '3', 'a', 'adv', 'an', 'biz', 'cgl', 'ck', 'co', 'diy', 'fa', 'fit', 'g', 'gd', 'his', 'int', 'jp',
  'k', 'lgbt', 'lit', 'm', 'mlp', 'mu', 'n', 'news', 'o', 'out', 'p', 'po', 'pw', 'qst', 'sci', 'sp',
  'tg', 'toy', 'trv', 'tv', 'v', 'vg', 'vm', 'vmg', 'vp', 'vr', 'vrpg', 'vst', 'vt', 'x',
]);

const THREAD_PATH = /^\/([a-z0-9]{1,5})\/thread\/([1-9]\d{0,11})(?:\/[^/]*)?\/?$/;
const REPLY_ANCHOR = /^#[pq]([1-9]\d{0,11})$/;

export interface FourChanLink {
  /** `<board>-<thread number>`. */
  id: string;
  /** Always "": a thread's link names nobody. */
  author: string;
  url: string;
  board: string;
  thread: string;
  /** The reply the link points at; "" for the thread itself. */
  reply: string;
}

/** A thread's link, or one of its replies'. */
export function fourChanUrl(board: string, thread: string, reply = ''): string {
  return `https://boards.4chan.org/${board}/thread/${thread}${reply ? `#p${reply}` : ''}`;
}

/**
 * A thread link on one of `FOURCHAN_BOARDS`; null for anything else. http(s) with no user, password
 * or port; the scheme may be left out, as every post row takes it.
 */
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
