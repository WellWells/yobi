/**
 * The lyrics window: a YouTube Music search link from an answer opens here instead of the system
 * browser. It picks the asked-for song from YouTube Music's results, opens it and switches to its
 * Lyrics tab, so the user reads the licensed lyrics (LyricFind / Musixmatch, named under them) on
 * YouTube Music's own page inside Yobi. Yobi only drives the page: it never reads the words out.
 *
 * Read by structure, not by the page's language: result links are `watch?v=` anchors, the Lyrics
 * tab is the player's second tab, the lyrics sit in its description shelf.
 */
import { BrowserWindow, shell } from 'electron';
import type { WebContents } from 'electron';
import { sendLog } from '../helpers';
import { getWindowIcon } from '../windows';
import { foldScript, makeFold, pickMusicResult, type MusicResult } from './lyricsService';
import { LYRICS_VIEWER_PARTITION, YOUTUBE_MUSIC_ORIGIN } from './lyricsLinks';
import { LYRICS_TAB, READ_RESULTS, SHOW_LYRICS, waitFor } from './musicPage';

/** What the window got to: the asked-for song opened, and its Lyrics tab shown. */
export interface LyricsViewerResult {
  song: boolean;
  lyrics: boolean;
  /** The opened song's title, from the selected row of YouTube Music's queue, for the log and the release self-test. */
  playing?: string;
  /** The song waits for the user to press play. */
  paused?: boolean;
}

let viewer: BrowserWindow | null = null;
/** Bumped per open: a song asked for while another is still loading takes the window over. */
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
  // The session's identity is set at startup with the other page sessions (index.ts).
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
      // Opens on the lyrics, not with the song suddenly playing: the user presses play.
      autoplayPolicy: 'document-user-activation-required',
    },
  });
  win.setMenuBarVisibility(false);
  // Links YouTube Music opens in a new window (artist sites, sharing) go to the system browser.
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

/**
 * Until the user clicks or presses a key in the page (a trusted event: the tab click above is not
 * one), every start of playback is paused; after that the player is theirs. Once per document.
 * Answers whether the player is there and paused; false before it exists.
 */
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

/**
 * The autoplay policy does not hold here: a navigation the main process starts counts as the
 * user's, so the song starts at once; pausing it once is not enough either, as YouTube Music starts
 * it again once the audio has loaded.
 */
async function holdPlayback(contents: WebContents, isCurrent: () => boolean): Promise<boolean> {
  return await waitFor<boolean>(contents, HOLD_PLAYBACK, (paused) => paused === true, isCurrent) === true;
}

/**
 * Opens `query` (`<artist> <title>`) in the lyrics window and shows the song's lyrics. `show: false`
 * is for the release self-test only. Never throws: what it got to is in the result and the log.
 */
export async function openLyricsViewer(query: string, options: { show?: boolean } = {}): Promise<LyricsViewerResult> {
  const show = options.show !== false;
  const win = windowFor(show);
  const mine = ++generation;
  const isCurrent = (): boolean => mine === generation && !win.isDestroyed();
  const contents = win.webContents;
  try {
    contents.loadURL(`${YOUTUBE_MUSIC_ORIGIN}/search?q=${encodeURIComponent(query)}`).catch(() => {
      // An in-page redirect aborts the first load; the page still arrives.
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
