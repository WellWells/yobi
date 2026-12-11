import { load } from 'cheerio';
import { youtubeWatchUrl } from '../../shared/youtubeUrl';
import type { YoutubeFetch } from './innertube';
import { YoutubeStatusError } from './innertube';

export const YOUTUBE_CHANNEL_ORDERS = ['latest', 'popular', 'shorts'] as const;
export type YoutubeChannelOrder = (typeof YOUTUBE_CHANNEL_ORDERS)[number];

export interface YoutubeFeedVideo {
  id: string;
  url: string;
  title: string;
  published: string;
  views: number | null;
  description: string;
}

const LIST_PREFIX: Readonly<Record<YoutubeChannelOrder, string>> = { latest: 'UULF', popular: 'UULP', shorts: 'UUSH' };

export function channelFeedUrl(channelId: string, order: YoutubeChannelOrder): string {
  return `https://www.youtube.com/feeds/videos.xml?playlist_id=${LIST_PREFIX[order]}${channelId.slice(2)}`;
}

export function parseChannelFeed(xml: string): { name: string; videos: YoutubeFeedVideo[] } {
  const $ = load(xml, { xml: true });
  const videos = $('entry').toArray().flatMap((el): YoutubeFeedVideo[] => {
    const entry = $(el);
    const id = entry.children('yt\\:videoId').text().trim();
    if (!/^[\w-]{11}$/.test(id)) return [];
    const views = entry.find('media\\:statistics').attr('views') ?? '';
    return [{
      id,
      url: youtubeWatchUrl(id),
      title: entry.children('title').text().trim(),
      published: entry.children('published').text().trim(),
      views: /^\d+$/.test(views) ? Number(views) : null,
      description: entry.find('media\\:description').text().trim(),
    }];
  });
  return { name: $('feed > author > name').first().text().trim(), videos };
}

export async function readChannelFeed(
  fetch: YoutubeFetch,
  channelId: string,
  order: YoutubeChannelOrder,
  signal?: AbortSignal,
): Promise<{ name: string; videos: YoutubeFeedVideo[] }> {
  const { status, text } = await fetch({ url: channelFeedUrl(channelId, order), ...(signal ? { signal } : {}) });
  if (status === 404) return { name: '', videos: [] };
  if (status >= 400) throw new YoutubeStatusError(status);
  return parseChannelFeed(text);
}
