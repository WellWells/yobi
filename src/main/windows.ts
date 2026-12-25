import { app, BrowserWindow, nativeImage, nativeTheme, shell } from 'electron';
import type { WebContents } from 'electron';
import * as path from 'node:path';
import { existsSync } from 'node:fs';
import { sendLog, sendToRenderer, sendActionNeededNotification, getAssetPath, setWorkerAttention } from './helpers';
import { toggleTempChatMode } from './tempChat';
import { getLangCache, t } from './i18n';
import { WORKER_USER_AGENTS } from './userAgent';
import { applyWorkerUserAgent } from './clientHints';
import { SILENT_WEB_PREFERENCES, muteWindow, hideBeforeMapping, parkWindowOffscreen, unparkWindow } from './silentWindow';
import { IPC, PROVIDER_URLS, isByokTargetUrl, providerFromUrl } from '../shared/types';
import { themeBackground } from '../shared/themes';
import { config } from './config';
import { activeCombos, fromElectronInput, matchesCombo, shortcutById } from '../shared/shortcuts';
import { SHOWS_UNTRIED } from '../shared/untried';
import { isHotkeyPaused } from './hotkey';
import { restoredWindowOptions, shouldStartMaximized, trackWindowBounds } from './windowBounds';
import { llmLane } from './flow/lanes';
import { forwardTrackpadGestures } from './trackpadGesture';
import { pinPageZoom } from './pageZoom';
import { watchSystemTextScale } from './systemTextScale';
import { deferSignInPrompt } from './deferredSignIn';
import { WORKER_PARTITION } from './workerPartition';

type WorkerWindowMode = 'automation' | 'interactive';

type AppLinkOpener = (url: string) => boolean;

let appLinkOpener: AppLinkOpener | null = null;

export function setAppLinkOpener(opener: AppLinkOpener): void {
  appLinkOpener = opener;
}

function openLinkFromApp(url: string): void {
  if (!/^https?:\/\//i.test(url)) return;
  if (appLinkOpener?.(url)) return;
  void shell.openExternal(url);
}

export function getWindowIcon(): Electron.NativeImage {
  if (process.platform === 'darwin') {
    return nativeImage.createFromPath(getAssetPath('icon-mac.png'));
  }
  const icoPath = getAssetPath('icon-win.ico');
  if (existsSync(icoPath)) {
    return nativeImage.createFromPath(icoPath);
  }
  return nativeImage.createFromPath(getAssetPath('icon-win.png'));
}

let mainWin: BrowserWindow | null = null;
let workerWin: BrowserWindow | null = null;
let workerVisibleBounds: Electron.Rectangle | null = null;
let workerWindowMode: WorkerWindowMode | null = null;
let workerRevealed = false;
let isAppQuitting = false;

type MainWinCloseHandler = (event: Electron.Event) => void;
let _mainWinCloseHandler: MainWinCloseHandler | null = null;

export function setMainWindowCloseHandler(handler: MainWinCloseHandler): void {
  _mainWinCloseHandler = handler;
}

export function getMainWin(): BrowserWindow | null {
  return mainWin;
}

export function getWorkerWin(): BrowserWindow | null {
  return workerWin;
}

export function isWorkerRevealed(): boolean {
  return workerRevealed;
}

export function setAppQuitting(value: boolean): void {
  isAppQuitting = value;
}

export function shouldStartHidden(argv: readonly string[] = process.argv): boolean {
  return config.closeToTray && argv.includes('--hidden');
}

interface MainWindowOptions {
  startHidden?: boolean;
}

export function createMainWindow(options?: MainWindowOptions): void {
  const startHidden = options?.startHidden === true;
  const isDev = !app.isPackaged;
  const preloadPath = path.join(__dirname, '../preload/index.js');

  mainWin = new BrowserWindow({
    ...restoredWindowOptions(),
    show: !startHidden,
    minWidth: 480,
    minHeight: 500,
    title: 'Yobi',
    frame: false,
    backgroundColor: themeBackground(config.theme, nativeTheme.shouldUseDarkColors),
    icon: getWindowIcon(),
    webPreferences: {
      preload: preloadPath,
      additionalArguments: isDev ? [SHOWS_UNTRIED] : [],
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  if (isDev && process.env['YOBI_DEVTOOLS']) {
    mainWin.webContents.openDevTools({ mode: 'detach' });
  }
  pinPageZoom(mainWin.webContents);
  watchSystemTextScale(mainWin);

  if (isDev) {
    mainWin.loadURL(process.env['ELECTRON_RENDERER_URL'] as string);
  } else {
    mainWin.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  if (startHidden) {
    const win = mainWin;
    win.once('show', () => {
      if (win.isDestroyed()) return;
      if (shouldStartMaximized()) win.maximize();
      trackWindowBounds(win);
    });
  } else {
    if (shouldStartMaximized()) mainWin.maximize();
    trackWindowBounds(mainWin);
  }

  const emitMaximized = (): void => sendToRenderer(IPC.WINDOW_MAXIMIZED_CHANGED, mainWin?.isMaximized() === true);
  mainWin.on('maximize', emitMaximized);
  mainWin.on('unmaximize', emitMaximized);

  mainWin.setMenuBarVisibility(false);

  mainWin.webContents.on('will-navigate', (event, url) => {
    if (url === mainWin?.webContents.getURL()) return;
    event.preventDefault();
    openLinkFromApp(url);
  });
  mainWin.webContents.setWindowOpenHandler(({ url }) => {
    openLinkFromApp(url);
    return { action: 'deny' };
  });

  mainWin.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) return;
    if (isHotkeyPaused()) return;
    const def = shortcutById('app.tempChat');
    const combos = activeCombos(def, process.platform === 'darwin', config.shortcuts['app.tempChat']);
    const pressed = fromElectronInput(input);
    const isMac = process.platform === 'darwin';
    if (!combos.some((combo) => matchesCombo(pressed, combo, [], { isMac }))) return;
    event.preventDefault();
    toggleTempChatMode();
  });
  forwardTrackpadGestures(mainWin.webContents);

  mainWin.on('close', (event) => {
    if (isAppQuitting) return;
    if (_mainWinCloseHandler) {
      _mainWinCloseHandler(event);
      return;
    }
    if (process.platform !== 'darwin') {
      event.preventDefault();
      void app.quit();
    }
  });

  mainWin.on('closed', () => { mainWin = null; });
}

export function destroyWorkerWindowForModeSwitch(): void {
  workerRevealed = false;
  if (!workerWin || workerWin.isDestroyed()) return;
  const previousWorkerWin = workerWin;
  previousWorkerWin.removeAllListeners('close');
  previousWorkerWin.removeAllListeners('closed');
  previousWorkerWin.destroy();
  workerWin = null;
  workerWindowMode = null;
}

function workerHomeUrl(targetUrl: string): string {
  return isByokTargetUrl(targetUrl) ? PROVIDER_URLS.gemini : targetUrl;
}

export function createWorkerWindow(initialUrl: string, mode: WorkerWindowMode = 'automation'): void {
  const bootUrl = workerHomeUrl(initialUrl);
  destroyWorkerWindowForModeSwitch();
  const workerPreload = path.join(__dirname, '../preload/worker.js');
  const webPreferences = mode === 'automation'
    ? {
        partition: WORKER_PARTITION,
        contextIsolation: false,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
        preload: workerPreload,
        ...SILENT_WEB_PREFERENCES,
      }
    : {
        partition: WORKER_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
        ...SILENT_WEB_PREFERENCES,
      };

  workerWin = new BrowserWindow({
    width: 1_280,
    height: 900,
    show: false,
    frame: true,
    autoHideMenuBar: true,
    skipTaskbar: true,
    hiddenInMissionControl: process.platform === 'darwin',
    focusable: false,
    hasShadow: false,
    title: 'Provider Worker',
    webPreferences,
  });
  workerWindowMode = mode;

  workerWin.setMenuBarVisibility(false);
  if (mode === 'automation') {
    workerWin.webContents.setWindowOpenHandler(() => ({
      action: 'allow',
      overrideBrowserWindowOptions: { webPreferences: { sandbox: false } },
    }));
  }

  hideBeforeMapping(workerWin);
  workerWin.showInactive();
  parkWindowOffscreen(workerWin);

  watchWorkerHealth(workerWin);
  workerWin.on('move', () => rememberWorkerVisibleBounds());
  workerWin.on('resize', () => rememberWorkerVisibleBounds());

  applyWorkerUserAgent(workerWin.webContents, WORKER_USER_AGENTS[providerFromUrl(bootUrl)]);
  muteWindow(workerWin);
  workerWin.loadURL(bootUrl);

  workerWin.webContents.on('did-finish-load', () => {
    if (!workerWin || workerWin.isDestroyed()) return;
    if (workerWin.isFocusable()) return;
    workerWin.webContents.focus();
  });

  workerWin.on('close', (event) => {
    if (isAppQuitting) return;
    event.preventDefault();
    hideWorkerWindow();
  });
  workerWin.on('closed', () => {
    workerWin = null;
    workerWindowMode = null;
    workerRevealed = false;
  });
}

export function revealWorkerWindow(): void {
  if (!workerWin || workerWin.isDestroyed()) return;
  if (workerVisibleBounds) {
    workerWin.setBounds(workerVisibleBounds);
  } else {
    workerWin.setPosition(100, 100);
  }
  if (process.platform !== 'darwin') {
    workerWin.setSkipTaskbar(false);
  }
  unparkWindow(workerWin);
  muteWindow(workerWin, false);
  workerWin.setFocusable(true);
  workerWin.show();
  workerWin.focus();
  if (!app.isPackaged) workerWin.webContents.openDevTools({ mode: 'detach' });
  rememberWorkerVisibleBounds();
  workerRevealed = true;
  setWorkerAttention('idle');
}

export async function showWorkerWindow(targetUrl: string): Promise<void> {
  const win = await ensureWorkerWindow(targetUrl);
  if (!win) return;
  revealWorkerWindow();
  await llmLane.runExclusive(async () => {
    const url = win.isDestroyed() ? 'gone' : win.webContents.getURL();
    if (url !== '' && url !== 'about:blank') return;
    await win.webContents.loadURL(workerHomeUrl(targetUrl)).catch(() => {});
  });
}

export function hideWorkerWindow(): void {
  workerRevealed = false;
  if (!workerWin || workerWin.isDestroyed()) return;
  if (workerWin.webContents.isDevToolsOpened()) workerWin.webContents.closeDevTools();
  rememberWorkerVisibleBounds();
  muteWindow(workerWin);
  workerWin.setSkipTaskbar(true);
  workerWin.setFocusable(false);
  if (workerWin.isVisible()) parkWindowOffscreen(workerWin);
}

function rememberWorkerVisibleBounds(): void {
  if (!workerWin || workerWin.isDestroyed()) return;
  if (!workerWin.isVisible()) return;
  if (workerWin.getOpacity() < 0.99) return;
  const [x, y] = workerWin.getPosition();
  if (x <= -9_000 || y <= -9_000) return;
  workerVisibleBounds = workerWin.getBounds();
}

function shouldSwitchWorkerMode(desired: WorkerWindowMode): boolean {
  if (desired === 'interactive') return true;
  if (!workerWin || workerWin.isDestroyed()) return true;
  return !workerRevealed;
}

export async function ensureWorkerWindow(
  initialUrl: string,
  mode: WorkerWindowMode = 'automation',
): Promise<BrowserWindow | null> {
  const needsRecreate =
    !workerWin ||
    workerWin.isDestroyed() ||
    (workerWindowMode !== mode && shouldSwitchWorkerMode(mode));
  if (needsRecreate) {
    createWorkerWindow(initialUrl, mode);
    await new Promise((r) => setTimeout(r, 1_200));
  }
  if (!workerWin || workerWin.isDestroyed()) return null;
  return workerWin;
}

export async function showInteractiveWorkerWindow(targetUrl: string): Promise<BrowserWindow | null> {
  const win = await ensureWorkerWindow(targetUrl, 'interactive');
  if (!win) return null;
  const currentUrl = win.webContents.getURL();
  if (currentUrl && currentUrl !== targetUrl) {
    await win.loadURL(targetUrl);
  }
  revealWorkerWindow();
  return win;
}

export async function showLoginWindowIfNeeded(
  providerLabel: string,
  targetUrl: string,
  startSignIn?: (contents: WebContents) => Promise<void>,
): Promise<void> {
  if (deferSignInPrompt(() => showLoginWindowIfNeeded(providerLabel, targetUrl, startSignIn))) {
    sendLog(`🔐 ${providerLabel} requires login — the sign-in window waits until the other signed-in AIs have been tried`);
    return;
  }
  const win = await showInteractiveWorkerWindow(targetUrl);
  if (!win) return;
  if (startSignIn) await startSignIn(win.webContents);
  setWorkerAttention('login');
  sendLog(`🔐 ${providerLabel} requires login — complete sign-in in the opened window`);
  const strings = getLangCache();
  sendActionNeededNotification(
    t(strings, 'login.notify.title', { provider: providerLabel }),
    t(strings, 'login.notify.body'),
    'warning',
  );
}

export function watchWorkerHealth(win: BrowserWindow): void {
  win.webContents.on('render-process-gone', (_event, details) => {
    sendLog(`💥 [Worker] page process gone: ${details.reason} (exit code ${details.exitCode})`);
  });
  win.on('unresponsive', () => sendLog('⏳ [Worker] page stopped responding'));
  win.on('responsive', () => sendLog('✅ [Worker] page responding again'));
}
