import { screen } from 'electron';
import { Semaphore } from '../flow/lanes';
import { SitePageTimeout, type SitePage } from '../sitePage';
import { acquireBrowser, type BrowserLease } from './browserProcess';
import { BrowserClosedError, type CdpPipe } from './cdpPipe';
import { hideBrowserWindowsFromTaskbar } from './toolWindows';

/*
 * A page of the user's own browser (the one Yobi starts on its profile folder), handed to a read
 * with the same `SitePage` shape as Yobi's hidden Electron windows. A read's window is never on
 * the screen, never takes focus and, on Windows, has no taskbar button (off the screen + a tool
 * window, so the page stays "visible" and the player runs). A hidden target is refused over the
 * pipe ("only when remote debugging is enabled"); minimizing throttles the page. macOS pulls
 * off-screen windows back, so there the window opens minimized. A sign-in window is an ordinary
 * visible one, placed on the screen the pointer is on: given no bounds, the browser reopens where
 * its last window was, and after a read that is off the screen.
 *
 * One page per profile folder at a time. The browser is borrowed before the page's turn is
 * awaited, so a read waiting behind another keeps the browser open; the page closes when `read`
 * settles, the deadline passes, the browser goes away or Stop is pressed.
 */

export const BROWSER_PAGE_TIMEOUT_MS = 50_000;
export const BROWSER_PAGE_READ_MS = 60_000;
const POLL_MS = 200;
const CLOSE_TARGET_MS = 2_000;

const SIGN_IN_WIDTH = 1_280;
const SIGN_IN_HEIGHT = 800;

interface WindowBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A sign-in window: 1,280 × 800 (the whole work area when that is smaller), centred on `area`. */
export function signInWindowBounds(area: Electron.Rectangle): WindowBounds {
  const width = Math.min(SIGN_IN_WIDTH, area.width);
  const height = Math.min(SIGN_IN_HEIGHT, area.height);
  return {
    left: Math.round(area.x + (area.width - width) / 2),
    top: Math.round(area.y + (area.height - height) / 2),
    width,
    height,
  };
}

/** The sign-in window's bounds on the screen the pointer is on; null when the screen cannot be asked. */
function signInBounds(): WindowBounds | null {
  try {
    return signInWindowBounds(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea);
  } catch {
    return null;
  }
}

/** Where a read's window opens: off every screen on Windows and Linux, minimized on macOS. */
export function readWindowParams(platform: NodeJS.Platform = process.platform): Record<string, unknown> {
  if (platform === 'darwin') return { newWindow: true, background: true, windowState: 'minimized' };
  return { newWindow: true, background: true, left: -32_000, top: -32_000, width: 1_280, height: 800 };
}

export interface BrowserPageOptions {
  exe: string;
  profileDir: string;
  url: string;
  /** Run in every page before the page's own scripts. */
  initScript?: string;
  /** URL patterns the page's requests are refused for (the video stream). */
  blockedUrls?: readonly string[];
  /** An ordinary window the user works in (sign-in) instead of a hidden reading one. */
  visible?: boolean;
  /** The whole read's deadline. */
  readMs?: number;
  /** Names the site in a timeout's message. */
  site?: string;
  /**
   * A window the person keeps open for themselves (a title being watched): it does not take the
   * folder's one-page-at-a-time turn, so reads go on beside it for as long as it stays open.
   */
  alongside?: boolean;
}

const gates = new Map<string, Semaphore>();

function gateFor(profileDir: string): Semaphore {
  let gate = gates.get(profileDir);
  if (!gate) {
    gate = new Semaphore(1);
    gates.set(profileDir, gate);
  }
  return gate;
}

function stopped(signal: AbortSignal): unknown {
  return signal.reason ?? new Error('Browser page read stopped');
}

/** Opens `opts.url` in the user's browser on Yobi's profile folder and hands the page to `read`. */
export async function withBrowserPage<T>(
  opts: BrowserPageOptions,
  signal: AbortSignal | undefined,
  read: (page: SitePage) => Promise<T>,
): Promise<T> {
  const lease = await acquireBrowser(opts.exe, opts.profileDir, signal);
  const gate = opts.alongside ? null : gateFor(opts.profileDir);
  try {
    await gate?.acquire(signal);
    try {
      signal?.throwIfAborted();
      return await openAndRead(lease, opts, signal, read);
    } finally {
      gate?.release();
    }
  } catch (err) {
    if (signal?.aborted) throw stopped(signal);
    throw err;
  } finally {
    // Not awaited: the answer does not wait for the browser to shut down.
    void lease.release();
  }
}

interface EvaluateResult {
  result?: { value?: unknown };
  exceptionDetails?: { text?: string; exception?: { description?: string } };
}

async function evaluateIn(cdp: CdpPipe, sessionId: string, code: string): Promise<unknown> {
  const answer = await cdp.send<EvaluateResult>('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }, sessionId);
  if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text ?? 'The page script failed');
  return answer.result?.value;
}

async function openAndRead<T>(
  lease: BrowserLease,
  opts: BrowserPageOptions,
  signal: AbortSignal | undefined,
  read: (page: SitePage) => Promise<T>,
): Promise<T> {
  const { cdp } = lease;
  const site = opts.site ?? 'browser';
  const readMs = opts.readMs ?? BROWSER_PAGE_READ_MS;
  let end = (_reason: unknown): void => {};
  const ended = new Promise<never>((_resolve, reject) => { end = reject; });
  ended.catch(() => {});
  const onAbort = (): void => end(stopped(signal as AbortSignal));
  signal?.addEventListener('abort', onAbort, { once: true });
  const deadline = setTimeout(() => end(new SitePageTimeout(site, readMs)), readMs);
  void cdp.closed.then(() => end(new BrowserClosedError()));
  const race = <R>(work: Promise<R>): Promise<R> => Promise.race([work, ended]);

  let targetId = '';
  let sessionId = '';
  let loadError = '';
  const stopWatching = cdp.onEvent((event) => {
    const closedTarget = event.method === 'Target.targetDestroyed' && event.params.targetId === targetId;
    const detached = event.method === 'Target.detachedFromTarget' && event.params.sessionId === sessionId && sessionId !== '';
    // The window was closed (the user closed the sign-in window, or the tab crashed).
    if (closedTarget || detached) end(new BrowserClosedError());
  });

  const evaluate = async (code: string): Promise<unknown> => {
    signal?.throwIfAborted();
    return race(evaluateIn(cdp, sessionId, code));
  };
  const waitFor = async (code: string, ms = BROWSER_PAGE_TIMEOUT_MS): Promise<unknown> => {
    const started = Date.now();
    while (Date.now() - started < ms) {
      signal?.throwIfAborted();
      if (loadError) throw new Error(`The ${site} page did not load: ${loadError}`);
      // Mid-navigation the page has no world to run in; the next poll tries again.
      const value = await evaluate(code).catch((err: unknown) => {
        if (signal?.aborted || err instanceof SitePageTimeout || err instanceof BrowserClosedError) throw err;
        return null;
      });
      if (value !== null && value !== undefined) return value;
      await race(new Promise((resolve) => setTimeout(resolve, POLL_MS)));
    }
    signal?.throwIfAborted();
    throw new SitePageTimeout(site, ms);
  };

  try {
    await race(cdp.send('Target.setDiscoverTargets', { discover: true }));
    const shown = opts.visible ? signInBounds() : null;
    const params = opts.visible ? { url: 'about:blank', newWindow: true, ...shown } : { url: 'about:blank', ...readWindowParams() };
    ({ targetId } = await race(cdp.send<{ targetId: string }>('Target.createTarget', params)));
    if (shown) {
      // The browser may still put it where its last window was: an off-screen reading one.
      const { windowId } = await race(cdp.send<{ windowId: number }>('Browser.getWindowForTarget', { targetId }));
      await race(cdp.send('Browser.setWindowBounds', { windowId, bounds: shown })).catch(() => undefined);
    }
    if (!opts.visible && process.platform !== 'darwin') {
      // The bounds again: some browsers place a new window where the last one was.
      const { windowId } = await race(cdp.send<{ windowId: number }>('Browser.getWindowForTarget', { targetId }));
      await race(cdp.send('Browser.setWindowBounds', { windowId, bounds: { left: -32_000, top: -32_000, width: 1_280, height: 800 } })).catch(() => undefined);
      await hideBrowserWindowsFromTaskbar(lease.pid);
    }
    ({ sessionId } = await race(cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true })));
    await race(cdp.send('Page.enable', {}, sessionId));
    if (opts.visible) await race(cdp.send('Page.bringToFront', {}, sessionId)).catch(() => undefined);
    if (opts.initScript) await race(cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: opts.initScript }, sessionId));
    if (opts.blockedUrls?.length) {
      await race(cdp.send('Network.enable', {}, sessionId));
      await race(cdp.send('Network.setBlockedURLs', { urls: [...opts.blockedUrls] }, sessionId));
    }
    const navigation = await race(cdp.send<{ errorText?: string }>('Page.navigate', { url: opts.url }, sessionId));
    // "Aborted" is a page replacing its own first load, not a failure.
    if (navigation.errorText && navigation.errorText !== 'net::ERR_ABORTED') loadError = navigation.errorText;
    return await race(read({ evaluate, waitFor }));
  } catch (err) {
    if (signal?.aborted) throw stopped(signal);
    throw err;
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener('abort', onAbort);
    stopWatching();
    if (targetId && !cdp.isClosed) {
      // Bounded: a browser that stopped answering is closed with the lease, not waited for.
      const closing = cdp.send('Target.closeTarget', { targetId }).catch(() => undefined);
      await Promise.race([closing, new Promise((resolve) => setTimeout(resolve, CLOSE_TARGET_MS))]);
    }
  }
}
