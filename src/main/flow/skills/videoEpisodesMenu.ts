/**
 * The words of a series' episode lists (`shared/videoEpisodes.ts` builds their buttons): the
 * episode menu's labels for its series, and the text above the seasons or a season's episodes.
 */
import { getLangCache, t } from '../../i18n';
import { episodeNavButtons, episodesView } from '../../../shared/videoEpisodes';
import type { VideoSeries } from '../../../shared/videoEpisodes';
import type { EpisodesPick } from '../../../shared/ytdl';
import type { FlowButton } from '../../../shared/types';

/** An episode menu's buttons for its series: "episodes", "previous", "next". */
export function seriesNavButtons(url: string, series: VideoSeries): FlowButton[] {
  const strings = getLangCache();
  return episodeNavButtons(url, series, {
    episodes: t(strings, 'ytdl.menu.episodes'),
    previous: t(strings, 'ytdl.menu.previousEpisode'),
    next: t(strings, 'ytdl.menu.nextEpisode'),
  });
}

/** The list an episodes word asks for: its text and its buttons. `compact` is a bot chat's menu. */
export function episodesMenu(url: string, series: VideoSeries, pick: EpisodesPick, compact: boolean): { text: string; buttons: FlowButton[] } {
  const strings = getLangCache();
  const view = episodesView(url, series, pick, compact);
  if (view.kind === 'seasons') {
    const episodes = series.seasons.reduce((sum, season) => sum + season.episodes.length, 0);
    const text = t(strings, 'ytdl.episodes.overview', { name: series.name, seasons: String(series.seasons.length), episodes: String(episodes) });
    return { text, buttons: view.buttons };
  }
  const header = t(strings, 'ytdl.episodes.season', { name: series.name, season: view.season.title, count: String(view.season.episodes.length) });
  const lines = view.episodes.map((episode, i) => {
    const minutes = Math.round(episode.durationS / 60);
    const name = [view.buttons[i]?.label ?? '', episode.title].filter(Boolean).join(' ');
    return [name, minutes > 0 ? t(strings, 'ytdl.episodes.minutes', { minutes: String(minutes) }) : ''].filter(Boolean).join(' · ');
  });
  return { text: [header, ...lines].join('\n'), buttons: view.buttons };
}
