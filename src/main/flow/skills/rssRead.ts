import { fetchRawResponse, parseRssFeed, type RssFeedItem } from '../../urlParser';

export const RSS_BURST_CAP = 5;

export interface FeedRead {
  items: RssFeedItem[];
  body: string;
}

export async function readFeed(url: string, signal?: AbortSignal): Promise<FeedRead> {
  const { status, text, finalUrl } = signal ? await fetchRawResponse(url, { signal }) : await fetchRawResponse(url);
  const items = parseRssFeed(text, finalUrl || url);
  if (items.length === 0 && status >= 400) throw new Error(`HTTP ${status}`);
  return { items, body: text };
}

export function feedItemTitle(item: RssFeedItem): string {
  return item.title?.trim() || item.link;
}
