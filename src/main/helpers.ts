import { app, Notification } from 'electron';
import type { BrowserWindow } from 'electron';
import * as path from 'node:path';
import type { UiNotificationPayload, WorkerAttention } from '../shared/types';
import { canonicalProviderUrl, IPC, PROVIDER_URLS } from '../shared/types';
import { appendLogLine, fileStamp } from './logFile';
import { eventWithoutClipboard, withoutClipboard } from './clipboardPrivacy';
import { currentLogTag } from './logScope';
import { relaunchArgs } from './relaunchFlag';

export { isHttpUrl } from '../shared/webUrl';

let _mainWin: BrowserWindow | null = null;
let _notifyEnabled = true;
let _workerReveal: (() => void) | null = null;
let _secretSettingsReveal: (() => void) | null = null;
let _settingsCategoryReveal: ((category: string) => void) | null = null;
let _siteVerificationOpener: ((site: string) => void) | null = null;
let _workerAttention: WorkerAttention = 'idle';

export function setMainWindow(win: BrowserWindow | null): void {
  _mainWin = win;
}

export function setWorkerReveal(fn: () => void): void {
  _workerReveal = fn;
}

export function setSecretSettingsReveal(fn: () => void): void {
  _secretSettingsReveal = fn;
}

export function setSettingsCategoryReveal(fn: (category: string) => void): void {
  _settingsCategoryReveal = fn;
}

export function setSiteVerificationOpener(fn: (site: string) => void): void {
  _siteVerificationOpener = fn;
}

export function setNotifyEnabled(enabled: boolean): void {
  _notifyEnabled = enabled;
}

export function applyLaunchAtStartup(enabled: boolean, hideOnStart: boolean = false): void {
  if (process.platform !== 'darwin' && process.platform !== 'win32') return;
  if (process.platform === 'win32') {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      path: process.execPath,
      args: enabled && hideOnStart ? ['--hidden'] : [],
    });
  } else {
    app.setLoginItemSettings({ openAtLogin: enabled });
  }
}

let beforeRelaunch: () => void = () => {};

export function setBeforeRelaunch(callback: () => void): void {
  beforeRelaunch = callback;
}

export function relaunchApp(reason = 'restart requested'): void {
  sendLog(`🔄 Relaunching Yobi (${reason})...`);
  beforeRelaunch();
  app.relaunch({ args: relaunchArgs() });
  setTimeout(() => app.quit(), 600);
}

export function sendLog(text: string): void {
  const tag = currentLogTag();
  const safe = withoutClipboard(text);
  const msg = tag ? `[${tag}] ${safe}` : safe;
  const now = new Date();
  const time = now.toLocaleTimeString('en-GB', { hour12: false });
  console.log(`[${time}] ${msg}`);
  const line = `[${fileStamp(now)}] ${msg}`;
  sendToRenderer(IPC.LOG, line);
  appendLogLine(line);
}

let tellBrowsers: ((channel: string, args: unknown[]) => void) | null = null;
let browsersOver: (() => void) | null = null;

export function setWebBroadcast(send: (channel: string, args: unknown[]) => void, startOver?: () => void): void {
  tellBrowsers = send;
  browsersOver = startOver ?? null;
}

export function startBrowsersOver(): void {
  browsersOver?.();
}

export function sendToRenderer(channel: string, ...args: unknown[]): void {
  if (_mainWin && !_mainWin.isDestroyed()) {
    _mainWin.webContents.send(channel, ...args);
  }
  tellBrowsers?.(channel, eventWithoutClipboard(args));
}

export function getMainWindow(): BrowserWindow | null {
  return _mainWin !== null && !_mainWin.isDestroyed() ? _mainWin : null;
}

export function isMainWindowAlive(): boolean {
  return _mainWin !== null && !_mainWin.isDestroyed();
}

export function isMainWindowFocused(): boolean {
  return getMainWindow()?.isFocused() === true;
}

export function setWorkerAttention(state: WorkerAttention): void {
  _workerAttention = state;
}

export function getWorkerAttention(): WorkerAttention {
  return _workerAttention;
}

export function sendWebNotification(
  title: string,
  body: string,
  level: UiNotificationPayload['level'] = 'success',
  action?: UiNotificationPayload['action'],
  noticeId?: string,
): void {
  if (!_notifyEnabled) return;
  emitNotification(title, body, level, action, noticeId);
}

export function sendSecurityNotification(
  title: string,
  body: string,
  action?: UiNotificationPayload['action'],
): void {
  emitNotification(title, body, 'error', action);
}

export function sendActionNeededNotification(
  title: string,
  body: string,
  level: UiNotificationPayload['level'],
  action?: UiNotificationPayload['action'],
): void {
  emitNotification(title, body, level, action);
}

export const NATIVE_SHOW_GRACE_MS = 1_500;

export interface NativeDeliveryEvents {
  once(event: 'show', listener: () => void): unknown;
  once(event: 'failed', listener: (event: unknown, error: string) => void): unknown;
}

export function watchNativeDelivery(
  notification: NativeDeliveryEvents,
  onUndelivered: (reason: string, refused: boolean) => void,
  graceMs: number = NATIVE_SHOW_GRACE_MS,
  onDelivered: () => void = () => {},
): void {
  let shown = false;
  let settled = false;
  const undelivered = (reason: string, refused: boolean): void => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    onUndelivered(reason, refused);
  };
  const timer = setTimeout(() => {
    if (!shown) return undelivered(`no show within ${graceMs} ms`, false);
    settled = true;
    onDelivered();
  }, graceMs);
  notification.once('show', () => { shown = true; });
  notification.once('failed', (_event, error) => undelivered(`failed: ${error}`, true));
}

let _systemRefusesNotices = false;

export function systemRefusesNotices(): boolean {
  return _systemRefusesNotices;
}

function setSystemRefusesNotices(refused: boolean): void {
  if (_systemRefusesNotices === refused) return;
  _systemRefusesNotices = refused;
  sendToRenderer(IPC.NOTIFY_REFUSED_CHANGED, refused);
}

function emitNotification(
  title: string,
  body: string,
  level: UiNotificationPayload['level'],
  action?: UiNotificationPayload['action'],
  noticeId?: string,
): void {
  const showInApp = (): void => {
    sendToRenderer(IPC.UI_NOTIFICATION, { title, body, level, action });
  };
  if (!Notification.isSupported()) {
    showInApp();
    return;
  }
  const notification = new Notification({
    title,
    body,
    urgency: level === 'error' ? 'critical' : 'normal',
    silent: false,
    ...(noticeId ? { id: noticeId } : {}),
  });
  if (action?.id === 'open-worker-window' && _workerReveal) {
    notification.on('click', _workerReveal);
  }
  if (action?.id === 'open-secret-settings' && _secretSettingsReveal) {
    notification.on('click', _secretSettingsReveal);
  }
  if (action?.id === 'open-bot-settings' && _settingsCategoryReveal) {
    const reveal = _settingsCategoryReveal;
    notification.on('click', () => reveal('bots'));
  }
  if (action?.id === 'open-connector-settings' && _settingsCategoryReveal) {
    const reveal = _settingsCategoryReveal;
    notification.on('click', () => reveal('connectors'));
  }
  if (action?.id === 'open-device-settings' && _settingsCategoryReveal) {
    const reveal = _settingsCategoryReveal;
    notification.on('click', () => reveal('phone'));
  }
  if (action?.id === 'open-site-verification' && action.site && _siteVerificationOpener) {
    const { site } = action;
    const open = _siteVerificationOpener;
    notification.on('click', () => open(site));
  }
  watchNativeDelivery(notification, (reason, refused) => {
    appendLogLine(`[${fileStamp(new Date())}] Native notification not shown (${reason}); falling back to the in-app toast`);
    showInApp();
    if (refused) setSystemRefusesNotices(true);
  }, NATIVE_SHOW_GRACE_MS, () => setSystemRefusesNotices(false));
  notification.show();
}

export function normalizeAiUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return PROVIDER_URLS.gemini;
  const canonical = canonicalProviderUrl(trimmed);
  if ((Object.values(PROVIDER_URLS) as string[]).includes(canonical)) return canonical;
  if (trimmed.includes('?')) return trimmed;
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

export function createTaskId(): string {
  return Math.random().toString(36).slice(2, 6).toUpperCase();
}

export function isExpiredCookie(expirationDate?: number): boolean {
  if (!expirationDate) return false;
  return expirationDate * 1000 <= Date.now();
}

export function maskToken(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '********';
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

const MAX_REQUESTER_NAME_CHARS = 64;

export function sanitizeRequesterName(raw: string | undefined): string {
  if (!raw) return '';
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  const chars = Array.from(collapsed);
  return chars.length <= MAX_REQUESTER_NAME_CHARS
    ? collapsed
    : chars.slice(0, MAX_REQUESTER_NAME_CHARS).join('');
}

export function getAssetPath(filename: string): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'assets', filename);
  }
  return path.join(__dirname, '../../assets', filename);
}
