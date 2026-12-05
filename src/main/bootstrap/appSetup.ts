import { app, nativeImage } from 'electron';
import { config } from '../config';
import {
  sendLog,
  sendToRenderer,
  setMainWindow,
  setNotifyEnabled,
  setWorkerReveal,
  getAssetPath,
} from '../helpers';
import { loadLanguageData, setLangCache, setEnCache } from '../i18n';
import {
  createMainWindow,
  createWorkerWindow,
  getMainWin,
  getWorkerWin,
  revealWorkerWindow,
  shouldStartHidden,
} from '../windows';
import { initializeUpdater } from '../updater';

export function setupPlatformIcons(): void {
  if (process.platform !== 'darwin') return;
  const dockIcon = nativeImage.createFromPath(getAssetPath('icon-mac.png'));
  app.dock?.setIcon(dockIcon);
  app.setAboutPanelOptions({
    applicationName: 'Yobi',
    iconPath: getAssetPath('icon-mac.png'),
  });
}

export async function loadInitialLanguages(): Promise<void> {
  const initialLang = await loadLanguageData(config.locale);
  if (initialLang) setLangCache(initialLang);
  const enLang = await loadLanguageData('en-US');
  if (enLang) setEnCache(enLang);
}

const WORKER_WARMUP_FALLBACK_MS = 5_000;

export function setupWindows(): void {
  createMainWindow({ startHidden: shouldStartHidden() });
  const mainWin = getMainWin();
  setMainWindow(mainWin);
  setWorkerReveal(() => {
    revealWorkerWindow();
  });
  setNotifyEnabled(config.notifyOnComplete);
  initializeUpdater({ sendLog, sendToRenderer });

  warmWorkerWindowAfterMainWindow(mainWin);
}

export function warmWorkerWindowAfterMainWindow(mainWin: Electron.BrowserWindow | null): void {
  let started = false;
  const start = (): void => {
    if (started) return;
    started = true;
    if (getWorkerWin()) return;
    createWorkerWindow(config.targetUrl);
  };

  if (!mainWin || mainWin.isDestroyed()) {
    start();
    return;
  }
  mainWin.webContents.once('did-finish-load', start);
  setTimeout(start, WORKER_WARMUP_FALLBACK_MS).unref?.();
}
