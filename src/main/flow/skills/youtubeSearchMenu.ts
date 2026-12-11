import { config } from '../../config';
import { getLangCache, t } from '../../i18n';
import { YOUTUBE_SEARCH_PAGES_MAX, YOUTUBE_SEARCH_SORTS, parseYoutubeSearchUrl, youtubeSearchUrl } from '../../../shared/linkSites/youtubeSearchLinks';
import type { YoutubeSearchLink } from '../../../shared/linkSites/youtubeSearchLinks';
import type { VideoRef } from '../../../shared/linkSites/types';
import type { FlowButton } from '../../../shared/types';
import { startsGroups } from '../../../shared/ytdl';
import type { YoutubeVideo } from '../../youtube/youtubeParse';
import type { YoutubeSearchAnswer, YoutubeService } from '../../youtube/youtubeService';
import type { VideoSearchList } from './videoSiteTypes';

export const YOUTUBE_LIST_SIZE = 6;

function literal(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/([\\`*_[\]~<>$|])/g, '\\$1');
}

function shortCount(count: number): string {
  const options = { notation: 'compact', maximumFractionDigits: 1 } as const;
  try {
    return new Intl.NumberFormat(config.locale, options).format(count);
  } catch {
    return new Intl.NumberFormat('en-US', options).format(count);
  }
}

function factsOf(video: YoutubeVideo): string[] {
  const strings = getLangCache();
  const count = video.views === null ? '' : shortCount(video.views);
  const facts = video.live
    ? [t(strings, 'ytdl.youtubeSearch.live'), count && t(strings, 'ytdl.youtubeSearch.watching', { count })]
    : [video.length, count && t(strings, 'ytdl.youtubeSearch.views', { count }), video.published];
  return [video.channel, ...facts].filter(Boolean);
}

function headerOf({ query, sort, page, period }: YoutubeSearchLink): string {
  const strings = getLangCache();
  const vars = { query, sort: t(strings, `ytdl.youtubeSearch.sort.${sort}`), page: String(page) };
  const header = t(strings, page > 1 ? 'ytdl.youtubeSearch.headerPage' : 'ytdl.youtubeSearch.header', vars);
  return period ? `${header}${t(strings, 'ytdl.youtubeSearch.uploaded', { period: t(strings, `ytdl.youtubeSearch.period.${period}`) })}` : header;
}

export function youtubeListText(search: YoutubeSearchLink, videos: readonly YoutubeVideo[], plain: boolean, pick = true): string {
  const first = (search.page - 1) * YOUTUBE_LIST_SIZE + 1;
  const rows = videos.map((video, i) => {
    const facts = factsOf(video).join(' · ');
    return plain
      ? `${first + i}. ${video.title}\n${facts}`
      : `${first + i}\\. [${literal(video.title)}](${video.url})  \n${literal(facts)}`;
  });
  const header = plain ? headerOf(search) : literal(headerOf(search));
  return [header, ...rows, ...(pick ? [t(getLangCache(), 'ytdl.youtubeSearch.pick')] : [])].join('\n\n');
}

export function youtubeListButtons(search: YoutubeSearchLink, { videos, more }: YoutubeSearchAnswer): FlowButton[] {
  const strings = getLangCache();
  const { query, sort, page } = search;
  const period = search.period ? { period: search.period } : {};
  const first = (page - 1) * YOUTUBE_LIST_SIZE + 1;
  const numbers = videos.map((video, i): FlowButton => ({ label: String(first + i), input: video.url }));
  const orders = page === 1 && videos.length < 2 ? [] : YOUTUBE_SEARCH_SORTS.map((option): FlowButton => {
    const label = t(strings, `ytdl.youtubeSearch.sort.${option}`);
    return { label: option === sort ? `✓ ${label}` : label, input: youtubeSearchUrl(query, { sort: option, ...period }) };
  });
  const pages: FlowButton[] = [
    ...(page > 1 ? [{ label: `◀ ${t(strings, 'ytdl.youtubeSearch.previous')}`, input: youtubeSearchUrl(query, { sort, page: page - 1, ...period }) }] : []),
    ...(more && page < YOUTUBE_SEARCH_PAGES_MAX ? [{ label: `${t(strings, 'ytdl.youtubeSearch.next')} ▶`, input: youtubeSearchUrl(query, { sort, page: page + 1, ...period }) }] : []),
    { label: t(strings, 'ytdl.search.notListed'), input: youtubeSearchUrl(query, { notListed: true }) },
  ];
  return startsGroups(true, numbers, orders, pages);
}

export async function readYoutubeList(
  service: YoutubeService,
  url: string,
  signal?: AbortSignal,
): Promise<{ search: YoutubeSearchLink; found: YoutubeSearchAnswer } | null> {
  const asked = parseYoutubeSearchUrl(url);
  if (!asked) return null;
  const read = (page: number): Promise<YoutubeSearchAnswer> => service.search({
    query: asked.query, sort: asked.sort, ...(asked.period ? { period: asked.period } : {}),
    offset: (page - 1) * YOUTUBE_LIST_SIZE, limit: YOUTUBE_LIST_SIZE,
  }, signal);
  let search = asked;
  let found = await read(search.page);
  if (found.videos.length === 0 && search.page > 1) {
    search = { ...asked, page: 1 };
    found = await read(1);
  }
  return found.videos.length > 0 ? { search, found } : null;
}

export async function youtubeSearchList(
  service: YoutubeService,
  ref: VideoRef,
  plain: boolean,
  signal?: AbortSignal,
): Promise<VideoSearchList | null> {
  const list = await readYoutubeList(service, ref.url, signal);
  return list && { text: youtubeListText(list.search, list.found.videos, plain), buttons: youtubeListButtons(list.search, list.found) };
}
