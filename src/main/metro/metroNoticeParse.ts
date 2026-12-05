import { load } from 'cheerio';
import type { MetroOperator } from './metroTypes';

export interface MetroNotice {
  operator: MetroOperator;
  date: string;
  title: string;
  url: string;
  body?: string;
}

const BODY_SELECTORS: Record<Exclude<MetroOperator, 'tmrt'>, string> = {
  trtc: '.area-essay .essay',
  tymc: '#print_area .editor',
  ntmetro: '#is-content',
  krtc: '#articleBox .pageWord',
};

export function noticeText(html: string): string {
  const $ = load(html);
  $('script, style, img').remove();
  $('br, p, div, li, tr, h1, h2, h3, h4, h5, h6').before(' ').after(' ');
  return clean($.root().text());
}

export function parseNoticeBody(operator: MetroOperator, html: string): string {
  if (operator === 'tmrt') throw new Error('Taichung MRT notices carry their text in the list');
  const body = load(html)(BODY_SELECTORS[operator]).first();
  const text = body.length > 0 ? noticeText(body.html() ?? '') : '';
  if (!text) throw new Error(`${operator} notice page has no body at ${BODY_SELECTORS[operator]}`);
  return text;
}

export const TMRT_SITE = 'https://www.tmrt.com.tw/';

export type TmrtNoticeList = 'news' | 'draft';

const TMRT_DETAIL_PATH = { news: 'announcement/latest-news', draft: 'announcement/draft-news' } as const;

function clean(text: string | undefined): string {
  return (text ?? '').replace(/\s+/gu, ' ').trim();
}

export function noticeDate(text: string): string | undefined {
  const match = /(\d{2,4})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})/u.exec(text);
  if (!match) return undefined;
  const raw = Number(match[1]);
  const year = raw < 1_911 ? raw + 1_911 : raw;
  const [month, day] = [Number(match[2]), Number(match[3])];
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function ownUrl(href: string | undefined, listUrl: string): string {
  if (!href) return listUrl;
  try {
    const url = new URL(href, listUrl);
    if (url.hostname !== new URL(listUrl).hostname || !/^https?:$/u.test(url.protocol)) return listUrl;
    url.protocol = 'https:';
    url.hash = '';
    return url.toString();
  } catch {
    return listUrl;
  }
}

export function newestFirst(list: readonly MetroNotice[]): MetroNotice[] {
  return list.map((notice, index) => ({ notice, index }))
    .sort((a, b) => (a.notice.date === b.notice.date ? a.index - b.index : a.notice.date < b.notice.date ? 1 : -1))
    .map(({ notice }) => notice);
}

interface RawItem {
  title: string;
  date: string;
  href?: string;
  body?: string;
}

function finish(operator: MetroOperator, items: readonly RawItem[], listUrl: string, what: string, mayBeEmpty = false): MetroNotice[] {
  const notices: MetroNotice[] = [];
  for (const item of items) {
    const date = noticeDate(item.date);
    if (!date || !item.title) continue;
    notices.push({ operator, date, title: item.title, url: ownUrl(item.href, listUrl), ...(item.body ? { body: item.body } : {}) });
  }
  if (notices.length === 0 && !mayBeEmpty) throw new Error(`${what} has no readable notices`);
  return newestFirst(notices);
}

export function parseTrtcNotices(html: string, listUrl: string): MetroNotice[] {
  const $ = load(html);
  const rows = $('.area-table table tbody tr');
  if (rows.length === 0) throw new Error('Taipei Metro news page has no list table');
  const items = rows.toArray().map((tr) => {
    const link = $(tr).find('td[data-title="標題"] a').first();
    return {
      title: clean(link.text()) || clean(link.attr('title')),
      date: clean($(tr).find('td[data-title="發布日期"]').text()),
      href: link.attr('href'),
    };
  });
  return finish('trtc', items, listUrl, 'Taipei Metro news list');
}

export function parseTymcNotices(html: string, listUrl: string): MetroNotice[] {
  const $ = load(html);
  const boxes = $('.newsbox figure.listbox');
  if (boxes.length === 0) throw new Error('TYMC news page has no news boxes');
  const items = boxes.toArray().map((box) => {
    const link = $(box).find('a[href]').first();
    return {
      title: clean($(box).find('.subject').first().text()) || clean(link.attr('title')),
      date: clean($(box).find('.date').first().text()),
      href: link.attr('href'),
    };
  });
  return finish('tymc', items, listUrl, 'TYMC news list');
}

export function parseNtmetroNotices(html: string, listUrl: string): MetroNotice[] {
  const $ = load(html);
  const entries = $('#posts .entry');
  if (entries.length === 0) throw new Error('New Taipei Metro news page has no entries');
  const items = entries.toArray().map((entry) => {
    const link = $(entry).find('.entry-title a').first();
    return {
      title: clean(link.text()) || clean(link.attr('title')),
      date: clean($(entry).find('.entry-meta li').first().text()),
      href: link.attr('href'),
    };
  });
  return finish('ntmetro', items, listUrl, 'New Taipei Metro news list');
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

export function parseTmrtNotices(json: unknown, list: TmrtNoticeList): MetroNotice[] {
  const rows = record(json).Rows;
  if (!Array.isArray(rows)) throw new Error(`Taichung MRT ${list} list has no rows`);
  const items = rows.map(record)
    .filter((row) => typeof row.ID === 'string' && typeof row.CreateTime === 'string')
    .sort((a, b) => String(b.CreateTime).localeCompare(String(a.CreateTime)))
    .map((row) => ({
      title: clean(typeof row.Title === 'string' ? row.Title : ''),
      date: String(row.CreateTime),
      href: `${TMRT_SITE}${TMRT_DETAIL_PATH[list]}/detail?id=${encodeURIComponent(String(row.ID))}`,
      body: typeof row.Description === 'string' ? noticeText(row.Description) : undefined,
    }));
  return finish('tmrt', items, `${TMRT_SITE}${TMRT_DETAIL_PATH[list]}`, `Taichung MRT ${list} list`);
}

export function parseKrtcNotices(html: string, listUrl: string, mayBeEmpty = false): MetroNotice[] {
  const $ = load(html);
  const list = $('.newsList');
  if (list.length === 0) throw new Error('KRTC page has no news list');
  const items = list.find('li').toArray().map((li) => {
    const link = $(li).find('a[href]').first();
    return {
      title: clean($(li).find('h3').first().text()),
      date: clean($(li).find('.bot').first().text()),
      href: link.attr('href'),
    };
  });
  return finish('krtc', items, listUrl, 'KRTC list', mayBeEmpty);
}
