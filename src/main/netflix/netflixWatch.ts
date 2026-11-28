/*
 * A Netflix title opened for the person to watch: an ordinary window of Yobi's browser for Netflix
 * (the one signed in under Settings), on the title's own player page. Nothing is read from it and
 * nothing of it is blocked: it is the person's own viewing. The window is theirs to close.
 *
 * Netflix plays in one page of a browser at a time: a second player page gets its error D7020
 * ("watching in several browsers or tabs") and never a manifest. So there is
 * one watching window — "open" again sends it to the new title — and while it is open no read
 * starts (`netflixWatching`): the read says so at once instead of waiting out its page.
 */
import { sendLog } from '../helpers';
import { withBrowserPage } from '../externalBrowser/browserPage';
import { BrowserClosedError } from '../externalBrowser/cdpPipe';
import { BrowserLaunchError } from '../externalBrowser/browserProcess';
import { SitePageTimeout } from '../sitePage';
import type { SitePage } from '../sitePage';
import { FlowUserError } from '../flow/userError';
import { netflixAccountStatus, netflixBrowser, netflixProfileDir } from './netflixBrowser';
import { leavePageFor } from './netflixPage';

/** How long a window left open is kept before Yobi closes it and lets the browser go. */
export const WATCH_WINDOW_MS = 12 * 60 * 60_000;
const ALIVE_POLL_MS = 2_000;

/** The watching window while it is open. */
let watching: { page: SitePage; browser: string } | null = null;
/** Opens wait for the one before them: two at once would both find no window and open two players. */
let openQueue: Promise<unknown> = Promise.resolve();

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Whether the person has a title open in the watching window: Netflix gives no other page a player then. */
export function netflixWatching(): boolean {
  return watching !== null;
}

/** What a read is told while the watching window is open. */
export function watchingRefusal(): FlowUserError {
  return new FlowUserError(
    'flow.error.netflixWatching', {},
    'The Netflix window opened for watching is still open, and Netflix plays in one page at a time: close it and try again',
  );
}

/**
 * Opens `url` (a title's player page) in the watching window — a new window of Yobi's browser for
 * Netflix, or the one already open, sent to the title — and returns the browser's name once it is
 * there. Signed out, no browser starts. A failure to start is worded for the person.
 */
export function openNetflixTitle(url: string): Promise<string> {
  const run = openQueue.then(() => showNetflixTitle(url));
  openQueue = run.catch(() => undefined);
  return run;
}

async function showNetflixTitle(url: string): Promise<string> {
  const needsSignIn = (): FlowUserError => new FlowUserError(
    'flow.error.videoSubtitlesNeedSignIn', { site: 'Netflix' }, 'Netflix is opened only with the account signed in under Settings',
  );
  if (!netflixAccountStatus().loggedIn) throw needsSignIn();
  if (watching) {
    const { page, browser } = watching;
    const moved = await page.evaluate(leavePageFor(url)).then(() => true, () => false);
    if (moved) {
      sendLog(`▶️ [Netflix] The watching window now shows ${url}`);
      return browser;
    }
  }
  const browser = await netflixBrowser();
  if (!netflixAccountStatus().loggedIn) throw needsSignIn();
  return new Promise<string>((resolve, reject) => {
    let mine: SitePage | null = null;
    const startFailed = (err: unknown): FlowUserError => new FlowUserError(
      'flow.error.netflixBrowserStart', { browser: browser.label }, err instanceof Error ? err.message : String(err),
    );
    withBrowserPage(
      { exe: browser.exe, profileDir: netflixProfileDir(), url, visible: true, alongside: true, readMs: WATCH_WINDOW_MS, site: 'Netflix' },
      undefined,
      async (page) => {
        mine = page;
        watching = { page, browser: browser.label };
        sendLog(`▶️ [Netflix] Opened ${url} in ${browser.label} for watching`);
        resolve(browser.label);
        // Held until the person closes the window: asking it anything fails from then on.
        for (;;) {
          await delay(ALIVE_POLL_MS);
          await page.evaluate('1').catch((err: unknown) => {
            // Between two documents the page has no world to answer in: only a closed window ends the wait.
            if (err instanceof BrowserClosedError || err instanceof SitePageTimeout) throw err;
          });
        }
      },
    ).catch((err: unknown) => {
      // Once the window is up its end is the person's doing; before that the open itself failed.
      if (mine && (err instanceof BrowserClosedError || err instanceof SitePageTimeout)) {
        sendLog(err instanceof SitePageTimeout ? '⌛ [Netflix] The watching window was left open too long and was closed' : '🚪 [Netflix] The watching window was closed');
        return;
      }
      sendLog(`⚠️ [Netflix] The watching window ended: ${err instanceof Error ? err.message : String(err)}`);
      reject(err instanceof BrowserLaunchError || err instanceof BrowserClosedError || err instanceof SitePageTimeout
        ? startFailed(err)
        : err);
    }).finally(() => {
      if (mine && watching?.page === mine) watching = null;
    });
  });
}
