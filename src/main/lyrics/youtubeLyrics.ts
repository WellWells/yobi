import { BrowserWindow, type WebContents } from 'electron';
import { strictYoutubeVideoId } from '../../shared/youtubeUrl';
import { youtubeLane } from '../flow/lanes';
import { raceAbort } from '../promiseRace';
import { hideBeforeMapping, muteWindow, parkWindowOffscreen, SILENT_WEB_PREFERENCES } from '../silentWindow';
import { LYRICS_VIEWER_PARTITION, YOUTUBE_MUSIC_ORIGIN } from './lyricsLinks';
import { LYRICS_TAB, READ_RESULTS, resultsSettled, SHOW_LYRICS, waitFor } from './musicPage';
import type { LyricsQuery, MusicResult } from './lyricsService';
import { songFromVideo, type LyricsDocument } from './lyricsOutput';
import { sendLog } from '../helpers';
import { pickRenamedSong } from './renamedSong';

const PAUSE_MEDIA = `document.addEventListener('play', event => {
  if (event.target instanceof HTMLMediaElement) event.target.pause();
}, true);`;

const READ_WORDS = `(() => {
  const shelf = [...document.querySelectorAll('ytmusic-description-shelf-renderer')].find(el => el.offsetParent !== null);
  if ([...document.querySelectorAll('audio, video')].some(media => !media.paused)) return { text: '' };
  const words = shelf?.querySelector('#description, .description');
  const title = document.querySelector('ytmusic-player-bar .title')?.textContent?.trim();
  const artist = document.querySelector('ytmusic-player-bar .byline a')?.textContent?.trim();
  return { text: words?.innerText?.trim() || '', title, artist };
})()`;

async function withMusicWindow<T>(signal: AbortSignal, read: (contents: WebContents, current: () => boolean) => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  const win = new BrowserWindow({
    show: false, focusable: false, skipTaskbar: true, hasShadow: false, hiddenInMissionControl: true,
    webPreferences: {
      partition: LYRICS_VIEWER_PARTITION, contextIsolation: true, sandbox: true, nodeIntegration: false,
      backgroundThrottling: false, disableDialogs: true, ...SILENT_WEB_PREFERENCES,
    },
  });
  const contents = win.webContents;
  muteWindow(win);
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const current = (): boolean => !win.isDestroyed() && !signal.aborted;
  const close = (): void => { if (!win.isDestroyed()) win.destroy(); };
  signal.addEventListener('abort', close, { once: true });
  try {
    await win.loadURL('about:blank');
    contents.debugger.attach();
    await contents.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: PAUSE_MEDIA });
    hideBeforeMapping(win);
    win.showInactive();
    parkWindowOffscreen(win);
    return await read(contents, current);
  } finally {
    signal.removeEventListener('abort', close);
    close();
  }
}

async function searchRows(contents: WebContents, current: () => boolean, search: string, wanted: (row: MusicResult) => boolean): Promise<MusicResult[]> {
  void contents.loadURL(`${YOUTUBE_MUSIC_ORIGIN}/search?q=${encodeURIComponent(search)}`).catch(() => {});
  let rows: MusicResult[] = [];
  const done = resultsSettled(wanted);
  await waitFor<MusicResult[]>(contents, READ_RESULTS, (read) => {
    rows = read;
    return done(read);
  }, current);
  return rows;
}

export function findMusicRecording(query: LyricsQuery, signal: AbortSignal, fold: (value: string) => string) {
  const stop = AbortSignal.any([signal, AbortSignal.timeout(25_000)]);
  return raceAbort(youtubeLane.runExclusive(() => withMusicWindow(stop, async (contents, current) => {
    const titles = [query.title, ...(query.titleAliases ?? [])].map(fold);
    const isSong = (row: MusicResult): boolean => Boolean(row.artist && titles.includes(fold(row.title)) && strictYoutubeVideoId(row.href));
    const rows = await searchRows(contents, current, query.title, isSong);
    const song = rows.find(isSong);
    const videoId = song && strictYoutubeVideoId(song.href);
    return song?.artist && videoId ? { title: song.title, artist: song.artist, videoId } : null;
  })), stop);
}

export function findRenamedSong(query: LyricsQuery, signal: AbortSignal, fold: (value: string) => string) {
  const stop = AbortSignal.any([signal, AbortSignal.timeout(25_000)]);
  return raceAbort(youtubeLane.runExclusive(() => withMusicWindow(stop, async (contents, current) => {
    const credited = (row: MusicResult): boolean => Boolean(pickRenamedSong(query, [row], fold) && strictYoutubeVideoId(row.href));
    const rows = await searchRows(contents, current, `${query.artist ?? ''} ${query.title}`.trim(), credited);
    const song = pickRenamedSong(query, rows.filter((row) => strictYoutubeVideoId(row.href)), fold);
    return song?.artist ? { title: song.title, artist: song.artist } : null;
  })), stop);
}

function gaveUp(why: string): null {
  sendLog(`[lyrics] YouTube Music read nothing: ${why}`);
  return null;
}

interface MusicWords { text: string; title?: string; artist?: string }

export function creditsMismatch(query: LyricsQuery, words: MusicWords, fold: (value: string) => string): string {
  const titles = [query.title, ...(query.titleAliases ?? [])].map(fold);
  const artists = [query.artist ?? '', ...(query.artistAliases ?? [])].filter(Boolean).map(fold);
  const credits = songFromVideo(words.title ?? '', words.artist ?? '');
  const shown = `(${words.title || 'no title'} / ${words.artist || 'no artist'})`;
  if (words.title && !titles.includes(fold(words.title)) && !titles.includes(fold(credits.title))) return `the page plays a song by another title ${shown}`;
  return !words.artist || artists.includes(fold(words.artist)) ? '' : `the page credits another artist ${shown}`;
}

async function readMusicPage(query: LyricsQuery, id: string | null, signal: AbortSignal, fold: (value: string) => string): Promise<LyricsDocument | null> {
  return withMusicWindow(signal, async (contents, current) => {
    const watch = (videoId: string): string => `${YOUTUBE_MUSIC_ORIGIN}/watch?v=${videoId}`;
    let videoId = id;
    if (!videoId) {
      const title = [query.title, ...(query.titleAliases ?? [])].map(fold);
      const artists = [query.artist ?? '', ...(query.artistAliases ?? [])].filter(Boolean).map(fold);
      const search = `${query.artist ?? ''} ${query.title}`.trim();
      const isMatch = (row: MusicResult): boolean => title.includes(fold(row.title)) && artists.some((artist) => fold(row.context).includes(artist));
      const results = await searchRows(contents, current, search, isMatch);
      const matches = results.filter(isMatch);
      const match = matches.find((row) => row.audioTrack) ?? matches[0];
      videoId = match ? strictYoutubeVideoId(match.href) : null;
      if (current() && !videoId) return gaveUp(`no row matched the song among ${results.length} search result(s)`);
    }
    if (!current() || !videoId) return null;
    const url = watch(videoId);
    void contents.loadURL(url).catch(() => {});
    const tab = await waitFor<string>(contents, LYRICS_TAB, (value) => value === 'on' || value === 'off', current);
    if (tab !== 'on') return current() ? gaveUp(`lyrics tab ${tab ?? 'not drawn'}`) : null;
    const shown = await waitFor<boolean>(contents, SHOW_LYRICS, Boolean, current);
    if (!shown || strictYoutubeVideoId(contents.getURL()) !== videoId) return current() ? gaveUp(shown ? 'the page moved to another song' : 'the lyrics shelf never opened') : null;
    const words = await waitFor<MusicWords>(contents, READ_WORDS, (row) => Boolean(row.text), current);
    if (!words?.text || strictYoutubeVideoId(contents.getURL()) !== videoId) return current() ? gaveUp(words?.text ? 'the page moved to another song' : 'the lyrics shelf stayed empty') : null;
    if (!id) {
      const mismatch = creditsMismatch(query, words, fold);
      if (mismatch) return gaveUp(mismatch);
    }
    return { title: words.title || query.title || videoId, artist: words.artist || query.artist || '', source: 'YouTube Music', url, text: words.text };
  });
}

export function readMusicLyrics(query: LyricsQuery, id: string | null, signal: AbortSignal, fold: (value: string) => string): Promise<LyricsDocument | null> {
  const stop = AbortSignal.any([signal, AbortSignal.timeout(45_000)]);
  return raceAbort(youtubeLane.runExclusive(() => readMusicPage(query, id, stop, fold)), stop);
}
