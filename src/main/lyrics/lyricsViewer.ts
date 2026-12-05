import { BrowserWindow, shell } from 'electron';
import type { WebContents } from 'electron';
import { sendLog } from '../helpers';
import { getWindowIcon } from '../windows';
import { foldScript, makeFold, pickMusicResult, type MusicResult } from './lyricsService';
import { LYRICS_VIEWER_PARTITION, YOUTUBE_MUSIC_ORIGIN } from './lyricsLinks';
import { LYRICS_TAB, READ_RESULTS, SHOW_LYRICS, waitFor } from './musicPage';

export interface LyricsViewerResult {
  song: boolean;
  lyrics: boolean;
  playing?: string;
  paused?: boolean;
}

let viewer: BrowserWindow | null = null;
let generation = 0;

function windowFor(show: boolean): BrowserWindow {
  if (viewer && !viewer.isDestroyed()) {
    if (show) {
      if (viewer.isMinimized()) viewer.restore();
      viewer.show();
      viewer.focus();
    }
    return viewer;
  }
  const win = new BrowserWindow({
    width: 1080,
    height: 840,
    show,
    icon: getWindowIcon(),
    autoHideMenuBar: true,
    webPreferences: {
      partition: LYRICS_VIEWER_PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      autoplayPolicy: 'document-user-activation-required',
    },
  });
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.on('closed', () => {
    if (viewer === win) viewer = null;
  });
  viewer = win;
  return win;
}

const PLAYING_TITLE = `(() => (document.querySelector('ytmusic-player-queue-item[selected] .song-title')?.textContent || '').trim())()`;

const HOLD_PLAYBACK = `(() => {
  const video = document.querySelector('video');
  if (!video) return false;
  if (!window.__lyricsHold) {
    window.__lyricsHold = true;
    let asked = false;
    const mark = (event) => { if (event.isTrusted) asked = true; };
    window.addEventListener('pointerdown', mark, true);
    window.addEventListener('keydown', mark, true);
    document.addEventListener('play', (event) => {
      if (!asked && event.target instanceof HTMLMediaElement) event.target.pause();
    }, true);
  }
  if (!video.paused) video.pause();
  return video.paused;
})()`;

async function holdPlayback(contents: WebContents, isCurrent: () => boolean): Promise<boolean> {
  return await waitFor<boolean>(contents, HOLD_PLAYBACK, (paused) => paused === true, isCurrent) === true;
}

export async function openLyricsViewer(query: string, options: { show?: boolean } = {}): Promise<LyricsViewerResult> {
  const show = options.show !== false;
  const win = windowFor(show);
  const mine = ++generation;
  const isCurrent = (): boolean => mine === generation && !win.isDestroyed();
  const contents = win.webContents;
  try {
    contents.loadURL(`${YOUTUBE_MUSIC_ORIGIN}/search?q=${encodeURIComponent(query)}`).catch(() => {
    });
    const results = await waitFor<MusicResult[]>(contents, READ_RESULTS, (list) => Array.isArray(list) && list.length > 0, isCurrent);
    if (!isCurrent()) return { song: false, lyrics: false };
    const fold = makeFold(await foldScript());
    const picked = results ? pickMusicResult(query, results, fold) : undefined;
    if (!picked) {
      sendLog('[lyrics] YouTube Music answered no song; the search results stay open');
      return { song: false, lyrics: false };
    }
    contents.loadURL(picked.href).catch(() => {});
    const tab = await waitFor<string>(contents, LYRICS_TAB, (state) => state === 'on' || state === 'off', isCurrent);
    if (!isCurrent()) return { song: true, lyrics: false };
    const playing = await contents.executeJavaScript(PLAYING_TITLE, true).catch(() => '') as string;
    if (tab !== 'on') {
      sendLog('[lyrics] YouTube Music has no lyrics tab for this song; the song stays open');
      return { song: true, lyrics: false, playing, paused: await holdPlayback(contents, isCurrent) };
    }
    const shown = await waitFor<boolean>(contents, SHOW_LYRICS, (value) => value === true, isCurrent);
    return { song: true, lyrics: shown === true, playing, paused: await holdPlayback(contents, isCurrent) };
  } catch (err) {
    sendLog(`⚠️ [lyrics] the lyrics window could not open the song: ${err instanceof Error ? err.message : String(err)}`);
    return { song: false, lyrics: false };
  }
}

export function closeLyricsViewer(): void {
  if (viewer && !viewer.isDestroyed()) viewer.destroy();
  viewer = null;
}
