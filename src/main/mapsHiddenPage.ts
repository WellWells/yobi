import { BrowserWindow, session } from 'electron';
import { userAgentForUrl } from './userAgent';
import { SILENT_WEB_PREFERENCES, muteWindow } from './silentWindow';
import { withTimeout } from './promiseRace';
import { markHeadless, unmarkHeadless } from './requestFilter';

const PARTITION = 'persist:gmaps';
const LOAD_TIMEOUT_MS = 25_000;
const JS_SETTLE_MS = 600;
const JS_EXEC_TIMEOUT_MS = 15_000;
const OVERALL_TIMEOUT_MS = LOAD_TIMEOUT_MS + 2 * JS_EXEC_TIMEOUT_MS + 5_000;

export type EvaluateScript = (script: string) => Promise<string | null>;

function safeDestroy(win: BrowserWindow): void {
  if (!win.isDestroyed()) win.destroy();
}

export async function readHiddenMapsPage<T>(
  url: string,
  fallback: T,
  read: (evaluate: EvaluateScript) => Promise<T>,
  onGiveUp?: () => void,
): Promise<T> {
  try {
    await session.fromPartition(PARTITION).cookies.set({
      url: 'https://www.google.com',
      name: 'CONSENT',
      value: 'YES+cb.20210328-17-p0.en+FX+000',
      domain: '.google.com',
    });
  } catch {}

  return new Promise((resolve) => {
    let settled = false;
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

    const contentsId = win.webContents.id;
    markHeadless(contentsId);

    const finish = (result: T): void => {
      if (settled) return;
      settled = true;
      clearTimeout(overall);
      unmarkHeadless(contentsId);
      safeDestroy(win);
      resolve(result);
    };

    const overall = setTimeout(() => {
      onGiveUp?.();
      finish(fallback);
    }, OVERALL_TIMEOUT_MS);

    const waitForLoad = (): Promise<boolean> => new Promise((res) => {
      let done = false;
      const settle = (ok: boolean): void => {
        if (done) return;
        done = true;
        clearTimeout(loadTimer);
        win.webContents.off('did-finish-load', onFinish);
        win.webContents.off('did-fail-load', onFail);
        res(ok);
      };
      const onFinish = (): void => settle(true);
      const onFail = (_e: unknown, code: number, _d: string, _u: string, isMainFrame: boolean): void => {
        if (!isMainFrame || code === -3) return;
        settle(false);
      };
      const loadTimer = setTimeout(() => settle(false), LOAD_TIMEOUT_MS);
      win.webContents.once('did-finish-load', onFinish);
      win.webContents.on('did-fail-load', onFail);
    });

    const evaluate: EvaluateScript = (script) => {
      if (settled) return Promise.resolve(null);
      return withTimeout(
        win.webContents.executeJavaScript(script, true) as Promise<string | null>,
        JS_EXEC_TIMEOUT_MS,
        () => new Error('extraction timed out'),
      ).catch(() => null);
    };

    const run = async (): Promise<void> => {
      win.loadURL(url).catch(() => {});
      const loaded = await waitForLoad();
      if (settled || !loaded) return finish(fallback);
      await new Promise((r) => setTimeout(r, JS_SETTLE_MS));
      if (settled) return;
      finish(await read(evaluate).catch(() => fallback));
    };

    void run();
  });
}
