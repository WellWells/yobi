import { load } from 'cheerio';
import { youtubeWatchUrl } from '../../shared/youtubeUrl';
import type { Json } from '../flow/skills/jsonPick';
import { arr, obj, str } from '../flow/skills/jsonPick';
import type { YoutubeFetch } from './innertube';
import { YoutubeShapeError, askInnertube, textOf, valuesOf } from './innertube';
import { ageSecondsOf } from './youtubeText';

export const YOUTUBE_CHANNEL_ORDERS = ['latest', 'popular', 'shorts'] as const;
export type YoutubeChannelOrder = (typeof YOUTUBE_CHANNEL_ORDERS)[number];

export interface YoutubeFeedVideo {
  id: string;
  url: string;
  title: string;
  published: string;
  views: number | null;
  viewsLabel?: string;
  description: string;
}

export interface YoutubeChannelList {
  name: string;
  videos: YoutubeFeedVideo[];
  rough?: true;
}

const LIST_MAX = 15;

const LIST_PREFIX: Readonly<Record<YoutubeChannelOrder, string>> = { latest: 'UULF', popular: 'UULP', shorts: 'UUSH' };

function playlistOf(channelId: string, order: YoutubeChannelOrder): string {
  return `${LIST_PREFIX[order]}${channelId.slice(2)}`;
}

export function channelFeedUrl(channelId: string, order: YoutubeChannelOrder): string {
  return `https://www.youtube.com/feeds/videos.xml?playlist_id=${playlistOf(channelId, order)}`;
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

function rowOf(node: Json, hl: string): YoutubeFeedVideo | null {
  const id = str(node.contentId) || str(valuesOf(node.onTap, 'reelWatchEndpoint')[0]?.videoId);
  const about = obj(obj(node.metadata)?.lockupMetadataViewModel);
  const title = textOf(about?.title) || textOf(obj(node.overlayMetadata)?.primaryText);
  if (!/^[\w-]{11}$/.test(id) || !title) return null;
  const rows = about
    ? arr(obj(obj(about.metadata)?.contentMetadataViewModel)?.metadataRows).slice(1)
    : [obj(node.overlayMetadata)?.secondRow];
  const labels = rows.flatMap((row) => arr(obj(row)?.metadataParts)).map((part) => textOf(obj(part)?.text)).filter(Boolean);
  const published = labels.find((label) => ageSecondsOf(label, hl) !== null) ?? '';
  const viewsLabel = labels.find((label) => label !== published && /\d/.test(label));
  return { id, url: youtubeWatchUrl(id), title, published, views: null, ...(viewsLabel ? { viewsLabel } : {}), description: '' };
}

export function parseChannelPage(answer: Json, hl: string): YoutubeChannelList {
  const rows = [...valuesOf(answer, 'lockupViewModel'), ...valuesOf(answer, 'shortsLockupViewModel')];
  const videos = new Map(rows.map((row) => rowOf(row, hl)).filter((video) => video !== null).map((video) => [video.id, video]));
  const noList = valuesOf(answer, 'alertRenderer').some((alert) => alert.type === 'ERROR');
  if (videos.size === 0 && !noList) throw new YoutubeShapeError('list of videos');
  return { name: textOf(valuesOf(answer, 'ownerText')[0]), videos: [...videos.values()].slice(0, LIST_MAX), rough: true };
}

const FEED_RETRIES = 3;

export async function readChannelList(
  fetch: YoutubeFetch,
  channelId: string,
  order: YoutubeChannelOrder,
  hl: string,
  signal?: AbortSignal,
): Promise<YoutubeChannelList> {
  const ask = (): ReturnType<YoutubeFetch> => fetch({ url: channelFeedUrl(channelId, order), ...(signal ? { signal } : {}) });
  let answer = await ask();
  for (let again = 0; again < FEED_RETRIES && answer.status >= 500; again += 1) answer = await ask();
  if (answer.status < 400) return parseChannelFeed(answer.text);
  return parseChannelPage(await askInnertube(fetch, 'browse', { browseId: `VL${playlistOf(channelId, order)}` }, hl, signal), hl);
}
