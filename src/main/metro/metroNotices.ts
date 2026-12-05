import { addDays } from '../rail/railTime';
import { browserHeaders, railJson, railText } from '../rail/railHttp';
import type { MetroDeps, MetroOperator } from './metroTypes';
import type { MetroNotice, TmrtNoticeList } from './metroNoticeParse';
import {
  TMRT_SITE, newestFirst, parseKrtcNotices, parseNoticeBody, parseNtmetroNotices, parseTmrtNotices, parseTrtcNotices, parseTymcNotices,
} from './metroNoticeParse';

export type { MetroNotice, TmrtNoticeList } from './metroNoticeParse';
export {
  noticeDate, noticeText, parseKrtcNotices, parseNoticeBody, parseNtmetroNotices, parseTmrtNotices, parseTrtcNotices, parseTymcNotices,
} from './metroNoticeParse';

export const MAX_NOTICES = 10;
const NOTICES_TTL_MS = 10 * 60_000;

export const TRTC_NEWS_URL = 'https://www.metro.taipei/News.aspx?n=30CCEFD2A45592BF&sms=72544237BBE4C5F6';
export const TYMC_NEWS_URL = 'https://www.tymetro.com.tw/tymetro-new/tw/_pages/news/11';
export const NTMETRO_NEWS_URL = 'https://www.ntmetro.com.tw/basic/?node=10003';
export const KRTC_NOTICE_URL = 'https://www.krtc.com.tw/Information/notice';
export const KRTC_NEWS_URL = 'https://www.krtc.com.tw/Information/news';

export function tmrtNoticeApi(list: TmrtNoticeList): string {
  return `${TMRT_SITE}api/public/Article/${list === 'news' ? 'News' : 'Draft'}?culture=tw&page=1&limit=${MAX_NOTICES}`;
}

export const NOTICE_LIST_PAGES: Record<MetroOperator, readonly string[]> = {
  trtc: [TRTC_NEWS_URL],
  tymc: [TYMC_NEWS_URL],
  ntmetro: [NTMETRO_NEWS_URL],
  tmrt: [`${TMRT_SITE}announcement/draft-news`, `${TMRT_SITE}announcement/latest-news`],
  krtc: [KRTC_NOTICE_URL, KRTC_NEWS_URL],
};

async function page(url: string, deps: MetroDeps): Promise<string> {
  return railText(deps.fetchFn, url, { headers: browserHeaders(url) }, deps.signal);
}

async function tmrtList(list: TmrtNoticeList, deps: MetroDeps): Promise<MetroNotice[]> {
  const url = tmrtNoticeApi(list);
  return parseTmrtNotices(await railJson(deps.fetchFn, url, { headers: browserHeaders(url, { Accept: 'application/json' }) }, deps.signal), list);
}

async function readLists(operator: MetroOperator, deps: MetroDeps): Promise<MetroNotice[][]> {
  switch (operator) {
    case 'trtc':
      return [parseTrtcNotices(await page(TRTC_NEWS_URL, deps), TRTC_NEWS_URL)];
    case 'tymc':
      return [parseTymcNotices(await page(TYMC_NEWS_URL, deps), TYMC_NEWS_URL)];
    case 'ntmetro':
      return [parseNtmetroNotices(await page(NTMETRO_NEWS_URL, deps), NTMETRO_NEWS_URL)];
    case 'tmrt':
      return Promise.all([tmrtList('draft', deps), tmrtList('news', deps)]);
    case 'krtc': {
      const [notice, news] = await Promise.all([page(KRTC_NOTICE_URL, deps), page(KRTC_NEWS_URL, deps)]);
      return [parseKrtcNotices(notice, KRTC_NOTICE_URL, true), parseKrtcNotices(news, KRTC_NEWS_URL)];
    }
  }
}

export function mergeNotices(lists: readonly (readonly MetroNotice[])[]): MetroNotice[] {
  const seen = new Set<string>();
  const joined = lists.flat().filter((notice) => {
    const key = `${notice.url}\n${notice.title}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return newestFirst(joined).slice(0, MAX_NOTICES);
}

export async function fetchNotices(operator: MetroOperator, deps: MetroDeps): Promise<MetroNotice[]> {
  return deps.memo(`notices-${operator}`, NOTICES_TTL_MS, async () => mergeNotices(await readLists(operator, deps)));
}

export const NOTICE_EXCERPT_MAX = 400;
const NOTICE_BODY_TTL_MS = 30 * 60_000;

export function noticeExcerpt(body: string, title: string): string {
  const text = body.startsWith(title) ? body.slice(title.length).trim() : body;
  return text.length > NOTICE_EXCERPT_MAX ? `${text.slice(0, NOTICE_EXCERPT_MAX - 1)}…` : text;
}

export async function fetchNoticeExcerpt(notice: MetroNotice, deps: MetroDeps): Promise<string> {
  if (Object.values(NOTICE_LIST_PAGES).some((pages) => pages.includes(notice.url))) throw new Error('the notice has no page of its own');
  const body = notice.body ?? await deps.memo(`notice-body-${notice.url}`, NOTICE_BODY_TTL_MS,
    async () => parseNoticeBody(notice.operator, await page(notice.url, deps)));
  return noticeExcerpt(body, notice.title);
}

export function recentNotices(list: readonly MetroNotice[], today: string, days = 3): MetroNotice[] {
  const from = addDays(today, 1 - days);
  return list.filter((notice) => notice.date >= from);
}
