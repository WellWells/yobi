import { screen } from 'electron';
import { Semaphore } from '../flow/lanes';
import { SitePageTimeout, type SitePage } from '../sitePage';
import { acquireBrowser, type BrowserLease } from './browserProcess';
import { BrowserClosedError, type CdpPipe } from './cdpPipe';
import { hideBrowserWindowsFromTaskbar } from './toolWindows';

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

function signInBounds(): WindowBounds | null {
  try {
    return signInWindowBounds(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea);
  } catch {
    return null;
  }
}

export function readWindowParams(platform: NodeJS.Platform = process.platform): Record<string, unknown> {
  if (platform === 'darwin') return { newWindow: true, background: true, windowState: 'minimized' };
  return { newWindow: true, background: true, left: -32_000, top: -32_000, width: 1_280, height: 800 };
}

export interface BrowserPageOptions {
  exe: string;
  profileDir: string;
  url: string;
  initScript?: string;
  blockedUrls?: readonly string[];
  visible?: boolean;
  readMs?: number;
  site?: string;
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
      const { windowId } = await race(cdp.send<{ windowId: number }>('Browser.getWindowForTarget', { targetId }));
      await race(cdp.send('Browser.setWindowBounds', { windowId, bounds: shown })).catch(() => undefined);
    }
    if (!opts.visible && process.platform !== 'darwin') {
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
      const closing = cdp.send('Target.closeTarget', { targetId }).catch(() => undefined);
      await Promise.race([closing, new Promise((resolve) => setTimeout(resolve, CLOSE_TARGET_MS))]);
    }
  }
}
