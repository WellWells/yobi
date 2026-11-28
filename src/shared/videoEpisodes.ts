/**
 * A series' episodes beside its episode's menu (Netflix): the episode menu's own buttons for the
 * series, the list of seasons, and a season's episodes a page at a time. Every list is built from
 * the read the episode's menu came from; only an episode's own link reads the site again.
 */
import { MAX_FLOW_BUTTONS, episodesWord, startsGroups } from './ytdl';
import type { EpisodesPick } from './ytdl';
import type { FlowButton } from './types';

export interface VideoEpisode {
  /** The episode's own link: picking it is pasting it. */
  url: string;
  seq: number;
  title: string;
  durationS: number;
}

export interface VideoSeason {
  /** The site's own name for the season. */
  title: string;
  episodes: readonly VideoEpisode[];
}

/** The series a video is an episode of: every season and episode in the site's order. */
export interface VideoSeries {
  name: string;
  seasons: readonly VideoSeason[];
  /** Where this video sits: indexes into `seasons` and its `episodes`; null when the list does not hold it. */
  at: { season: number; episode: number } | null;
}

/** How many of a long list get a button each on one page: its page buttons take the room left. */
export const EPISODES_PER_PAGE = 10;

/** The episodes before and after the one read, across seasons; null at either end or when its place is unknown. */
export function neighbourEpisodes(series: VideoSeries): { previous: VideoEpisode | null; next: VideoEpisode | null } {
  if (!series.at) return { previous: null, next: null };
  const all = series.seasons.flatMap((season) => season.episodes);
  const index = series.seasons.slice(0, series.at.season).reduce((sum, season) => sum + season.episodes.length, 0) + series.at.episode;
  return { previous: all[index - 1] ?? null, next: all[index + 1] ?? null };
}

/** An episode menu's buttons for its series: "episodes", then "previous" and "next" where there is one. */
export function episodeNavButtons(
  url: string,
  series: VideoSeries,
  labels: { episodes: string; previous: string; next: string },
): FlowButton[] {
  const { previous, next } = neighbourEpisodes(series);
  return [
    { label: labels.episodes, input: `${url} ${episodesWord(0)}` },
    ...(previous ? [{ label: labels.previous, input: previous.url }] : []),
    ...(next ? [{ label: labels.next, input: next.url }] : []),
  ];
}

/** One page of a list: `start` to `end` (exclusive) of its items. */
export interface ListPage {
  page: number;
  pages: number;
  start: number;
  end: number;
}

/** A list that fits a menu is one page; a longer one goes `EPISODES_PER_PAGE` at a time. `page` out of range is the nearest. */
export function listPage(count: number, page: number): ListPage {
  const pages = count <= MAX_FLOW_BUTTONS ? 1 : Math.ceil(count / EPISODES_PER_PAGE);
  const size = pages === 1 ? count : EPISODES_PER_PAGE;
  const at = Math.min(Math.max(page, 1), pages);
  return { page: at, pages, start: (at - 1) * size, end: Math.min(count, at * size) };
}

/** What an episodes word shows: the seasons, or one season's page of episodes. */
export type EpisodesView =
  | { kind: 'seasons'; buttons: FlowButton[] }
  | { kind: 'season'; season: VideoSeason; episodes: readonly VideoEpisode[]; buttons: FlowButton[] };

function range(first: number, last: number): string {
  return first === last ? String(first) : `${first}–${last}`;
}

/** The buttons to the pages before and after `page`; `numberOf` is what an item is called (its number). */
function pageButtons(url: string, season: number, count: number, page: ListPage, numberOf: (index: number) => number): FlowButton[] {
  const buttons: FlowButton[] = [];
  if (page.page > 1) {
    const before = listPage(count, page.page - 1);
    buttons.push({ label: `◀ ${range(numberOf(before.start), numberOf(before.end - 1))}`, input: `${url} ${episodesWord(season, before.page)}` });
  }
  if (page.page < page.pages) {
    const after = listPage(count, page.page + 1);
    buttons.push({ label: `${range(numberOf(after.start), numberOf(after.end - 1))} ▶`, input: `${url} ${episodesWord(season, after.page)}` });
  }
  return buttons;
}

/**
 * The list `pick` asks for. A series with several seasons lists them first; one season, or a
 * season named, lists its episodes — on the page named, else the page holding the episode read.
 * A season the series does not have falls back to the list of seasons. `compact` (a bot chat) puts
 * the page buttons in a group of their own.
 */
export function episodesView(url: string, series: VideoSeries, pick: EpisodesPick, compact: boolean): EpisodesView {
  const single = series.seasons.length === 1;
  const index = single ? 0 : pick.season - 1;
  const season = series.seasons[index];
  if (!season) {
    const page = listPage(series.seasons.length, pick.page);
    const items = series.seasons.slice(page.start, page.end)
      .map((s, i): FlowButton => ({ label: s.title, input: `${url} ${episodesWord(page.start + i + 1)}` }));
    return { kind: 'seasons', buttons: startsGroups(compact, items, pageButtons(url, 0, series.seasons.length, page, (i) => i + 1)) };
  }
  const count = season.episodes.length;
  const held = series.at?.season === index ? Math.floor(series.at.episode / EPISODES_PER_PAGE) + 1 : 1;
  const page = listPage(count, pick.page || held);
  const number = (i: number): number => season.episodes[i]?.seq || i + 1;
  const episodes = season.episodes.slice(page.start, page.end);
  const items = episodes.map((episode, i): FlowButton => ({ label: String(number(page.start + i)), input: episode.url }));
  return { kind: 'season', season, episodes, buttons: startsGroups(compact, items, pageButtons(url, index + 1, count, page, number)) };
}
