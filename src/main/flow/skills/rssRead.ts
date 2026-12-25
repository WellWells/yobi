import { fetchRawResponse, parseRssFeed, type RssFeedItem } from '../../urlParser';

export const RSS_BURST_CAP = 5;

export interface FeedRead {
  items: RssFeedItem[];
  body: string;
}

function newestFirst(items: RssFeedItem[]): RssFeedItem[] {
  const timeOf = (item: RssFeedItem): number => Date.parse(item.pubDate ?? '');
  const isDated = (item: RssFeedItem): boolean => Number.isFinite(timeOf(item));
  const dated = items.filter(isDated);
  if (dated.length < 2) return items;
  const steps = dated.slice(1).map((item, i) => Math.sign(timeOf(item) - timeOf(dated[i])));
  const rises = steps.filter((step) => step > 0).length;
  const falls = steps.filter((step) => step < 0).length;
  if (Math.min(rises, falls) > Math.max(1, (rises + falls) / 4)) return items;
  const listed = rises > falls ? [...items].reverse() : items;
  const sorted = listed.filter(isDated).sort((a, b) => timeOf(b) - timeOf(a));
  let next = 0;
  return listed.map((item) => (isDated(item) ? sorted[next++] : item));
}

export async function readFeed(url: string, signal?: AbortSignal): Promise<FeedRead> {
  const { status, text, finalUrl } = await fetchRawResponse(url, { validateRedirectHost: () => undefined, signal });
  const items = newestFirst(parseRssFeed(text, finalUrl || url));
  if (items.length === 0 && status >= 400) throw new Error(`HTTP ${status}`);
  return { items, body: text };
}

export function feedItemTitle(item: RssFeedItem): string {
  return item.title?.trim() || item.link;
}
