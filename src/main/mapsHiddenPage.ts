import { BrowserWindow, session } from 'electron';
import { userAgentForUrl } from './userAgent';
import { SILENT_WEB_PREFERENCES, muteWindow } from './silentWindow';
import { isPublicWebOnly } from './net/publicWebScope';
import { withTimeout } from './promiseRace';
import { guardPublicOnly, markHeadless, unguardPublicOnly, unmarkHeadless } from './requestFilter';

const PARTITION = 'persist:gmaps';
const LOAD_TIMEOUT_MS = 25_000;
const JS_SETTLE_MS = 600;
const JS_EXEC_TIMEOUT_MS = 15_000;
const OVERALL_TIMEOUT_MS = LOAD_TIMEOUT_MS + 2 * JS_EXEC_TIMEOUT_MS + 5_000;

export type EvaluateScript = (script: string) => Promise<string | null>;

function safeDestroy(win: BrowserWindow): void {
  if (!win.isDestroyed()) win.destroy();
}

async function setConsentCookie(): Promise<void> {
  await session.fromPartition(PARTITION).cookies.set({
    url: 'https://www.google.com',
    name: 'CONSENT',
    value: 'YES+cb.20210328-17-p0.en+FX+000',
    domain: '.google.com',
  });
}

function openWindow(url: string): BrowserWindow {
  const win = new BrowserWindow({
    x: -20_000,
    y: -20_000,
    width: 1_280,
    height: 900,
    show: false,
    skipTaskbar: true,
    focusable: false,
    webPreferences: {
      partition: PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      disableDialogs: true,
      ...SILENT_WEB_PREFERENCES,
    },
  });
  win.webContents.setUserAgent(userAgentForUrl(url));
  muteWindow(win);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  return win;
}

function watchLoad(win: BrowserWindow): { loaded: Promise<boolean>; end: () => void } {
  let end = (): void => {};
  const loaded = new Promise<boolean>((resolve) => {
    let done = false;
    const settle = (ok: boolean): void => {
      if (done) return;
      done = true;
      clearTimeout(loadTimer);
      win.webContents.off('did-finish-load', onFinish);
      win.webContents.off('did-fail-load', onFail);
      resolve(ok);
    };
    const onFinish = (): void => settle(true);
    const onFail = (_e: unknown, code: number, _d: string, _u: string, isMainFrame: boolean): void => {
      if (!isMainFrame || code === -3) return;
      settle(false);
    };
    const loadTimer = setTimeout(() => settle(false), LOAD_TIMEOUT_MS);
    end = () => settle(false);
    win.webContents.once('did-finish-load', onFinish);
    win.webContents.on('did-fail-load', onFail);
  });
  return { loaded, end };
}

export function readHiddenMapsPage<T>(
  url: string,
  fallback: T,
  read: (evaluate: EvaluateScript) => Promise<T>,
  onGiveUp?: () => void,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) return Promise.resolve(fallback);
  const publicOnly = isPublicWebOnly();

  return new Promise((resolve, reject) => {
    let settled = false;
    let release = (): void => {};

    const end = (settle: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(overall);
      signal?.removeEventListener('abort', stop);
      release();
      settle();
    };
    const finish = (result: T): void => end(() => resolve(result));
    const stop = (): void => finish(fallback);
    signal?.addEventListener('abort', stop, { once: true });

    const overall = setTimeout(() => {
      onGiveUp?.();
      stop();
    }, OVERALL_TIMEOUT_MS);

    const run = async (): Promise<void> => {
      await setConsentCookie().catch(() => {});
      if (settled) return;

      const win = openWindow(url);
      const contentsId = win.webContents.id;
      const load = watchLoad(win);
      release = () => {
        load.end();
        unmarkHeadless(contentsId);
        unguardPublicOnly(contentsId);
        safeDestroy(win);
      };
      markHeadless(contentsId);
      if (publicOnly) guardPublicOnly(contentsId, stop);

      const evaluate: EvaluateScript = (script) => {
        if (settled) return Promise.resolve(null);
        return withTimeout(
          win.webContents.executeJavaScript(script, true) as Promise<string | null>,
          JS_EXEC_TIMEOUT_MS,
          () => new Error('extraction timed out'),
        ).catch(() => null);
      };

      win.loadURL(url).catch(() => {});
      if (!await load.loaded) return stop();
      await new Promise((r) => setTimeout(r, JS_SETTLE_MS));
      if (settled) return;
      finish(await read(evaluate).catch(() => fallback));
    };

    run().catch((err: unknown) => end(() => reject(err)));
  });
}
