import { sendLog } from '../helpers';
import { withBrowserPage } from '../externalBrowser/browserPage';
import { BrowserClosedError } from '../externalBrowser/cdpPipe';
import { BrowserLaunchError } from '../externalBrowser/browserProcess';
import { SitePageTimeout } from '../sitePage';
import type { SitePage } from '../sitePage';
import { FlowUserError } from '../flow/userError';
import { netflixAccountStatus, netflixBrowser, netflixProfileDir } from './netflixBrowser';
import { leavePageFor } from './netflixPage';

export const WATCH_WINDOW_MS = 12 * 60 * 60_000;
const ALIVE_POLL_MS = 2_000;

let watching: { page: SitePage; browser: string } | null = null;
let openQueue: Promise<unknown> = Promise.resolve();

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function netflixWatching(): boolean {
  return watching !== null;
}

export function watchingRefusal(): FlowUserError {
  return new FlowUserError(
    'flow.error.netflixWatching', {},
    'The Netflix window opened for watching is still open, and Netflix plays in one page at a time: close it and try again',
  );
}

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
        for (;;) {
          await delay(ALIVE_POLL_MS);
          await page.evaluate('1').catch((err: unknown) => {
            if (err instanceof BrowserClosedError || err instanceof SitePageTimeout) throw err;
          });
        }
      },
    ).catch((err: unknown) => {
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
