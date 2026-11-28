import type { WebContents } from 'electron';
import type { MusicResult } from './lyricsService';

const STEP_TIMEOUT_MS = 15_000;
const POLL_MS = 400;
const RESULTS_READ = 30;

export async function waitFor<T>(contents: WebContents, script: string, done: (value: T) => boolean, isCurrent: () => boolean): Promise<T | undefined> {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  while (Date.now() < deadline && isCurrent() && !contents.isDestroyed()) {
    try {
      const value = await contents.executeJavaScript(script, false) as T;
      if (done(value)) return value;
    } catch {
      // The page is between navigations; try again.
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  return undefined;
}

/** Polls of the same result list that count as the search having finished drawing. */
const SETTLED_POLLS = 3;

/**
 * A `waitFor` check for search results: done once a wanted row is there, or once the rows have
 * stopped changing. The page draws its results in parts; on a busy machine the first part, without
 * the song, was taken for the whole answer and the read found nothing.
 */
export function resultsSettled(wanted: (row: MusicResult) => boolean): (rows: MusicResult[]) => boolean {
  let last = '';
  let same = 0;
  return (rows) => {
    if (rows.some(wanted)) return true;
    const key = rows.map((row) => row.href).join(' ');
    same = key === last ? same + 1 : 1;
    last = key;
    return rows.length > 0 && same >= SETTLED_POLLS;
  };
}

export const READ_RESULTS = `(() => [...document.querySelectorAll('a[href*="watch?v="]')].slice(0, ${RESULTS_READ}).map((a) => {
  const row = a.closest('ytmusic-responsive-list-item-renderer, ytmusic-card-shelf-renderer');
  const endpoint = a.data?.navigationEndpoint ?? row?.data?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint;
  return {
    href: a.href, title: (a.textContent || '').trim(),
    artist: row?.querySelector('a[href*="channel/"]')?.textContent?.trim(),
    audioTrack: endpoint?.watchEndpoint?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig?.musicVideoType === 'MUSIC_VIDEO_TYPE_ATV',
    context: ((row || a).textContent || '').slice(0, 400),
  };
}).filter((r) => r.title))()`;

export const LYRICS_TAB = `(() => {
  const tab = document.querySelectorAll('tp-yt-paper-tab')[1];
  if (!tab) return 'none';
  return tab.hasAttribute('disabled') || tab.getAttribute('aria-disabled') === 'true' ? 'off' : 'on';
})()`;

export const SHOW_LYRICS = `(() => {
  const tab = document.querySelectorAll('tp-yt-paper-tab')[1];
  if (tab && tab.getAttribute('aria-selected') !== 'true') tab.click();
  const shelf = document.querySelector('ytmusic-description-shelf-renderer');
  return Boolean(shelf && shelf.offsetParent !== null);
})()`;
