import { app, BrowserWindow, globalShortcut, screen } from 'electron';
import type { DisplayLike, Point, Rect, Size } from './geometry';
import { displayAtPoint } from './geometry';
import { REGION_OVERLAY_SCRIPT, REGION_OVERLAY_URL, parseOverlayAnswer } from './overlayPage';
import type { OverlayPayload } from './overlayPage';
import { SILENT_WEB_PREFERENCES, muteWindow } from '../silentWindow';

export interface OverlayShot {
  display: DisplayLike;
  imageUrl: string;
}

export interface OverlaySelection {
  displayId: number;
  rect: Rect;
  viewport: Size;
}

export interface OverlayOptions {
  hint: string;
  cursor: Point;
  beforeClose?: () => void;
}

export const OVERLAY_TIMEOUT_MS = 120_000;
const ESCAPE = 'Escape';

const DISPLAY_EVENTS = ['display-added', 'display-removed', 'display-metrics-changed'] as const;

export function invalidatesOverlay(event: string, changedMetrics?: readonly string[]): boolean {
  if (event !== 'display-metrics-changed') return true;
  return (changedMetrics ?? []).some((metric) => metric === 'bounds' || metric === 'scaleFactor' || metric === 'rotation');
}

let sessionOpen = false;

export function isOverlayOpen(): boolean {
  return sessionOpen;
}

function createOverlayWindow(display: DisplayLike): BrowserWindow {
  const win = new BrowserWindow({
    ...display.bounds,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hiddenInMissionControl: true,
    alwaysOnTop: true,
    enableLargerThanScreen: true,
    roundedCorners: false,
    focusable: true,
    webPreferences: {
      ...SILENT_WEB_PREFERENCES,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  }
  muteWindow(win);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  return win;
}

async function prepareOverlay(win: BrowserWindow, payload: OverlayPayload): Promise<boolean> {
  await win.loadURL(REGION_OVERLAY_URL);
  await win.webContents.executeJavaScript(REGION_OVERLAY_SCRIPT);
  const ready = await win.webContents.executeJavaScript(`window.__yobiRegion.prepare(${JSON.stringify(payload)})`);
  return ready === true;
}

export async function runOverlaySession(shots: readonly OverlayShot[], options: OverlayOptions): Promise<OverlaySelection | null> {
  if (sessionOpen || shots.length === 0) return null;
  sessionOpen = true;

  const overlays: Array<{ win: BrowserWindow; shot: OverlayShot }> = [];
  let settled = false;
  let resolveOutcome: (value: OverlaySelection | null) => void = () => {};
  const outcome = new Promise<OverlaySelection | null>((resolve) => { resolveOutcome = resolve; });
  const settle = (value: OverlaySelection | null): void => {
    if (settled) return;
    settled = true;
    resolveOutcome(value);
  };
  const cancel = (): void => settle(null);
  const timer = setTimeout(cancel, OVERLAY_TIMEOUT_MS);
  const displayListeners = DISPLAY_EVENTS.map((event) => ({
    event,
    listener: (_event: unknown, _display: unknown, changedMetrics?: string[]): void => {
      if (invalidatesOverlay(event, changedMetrics)) cancel();
    },
  }));
  let escapeBound = false;

  try {
    for (const shot of shots) {
      const win = createOverlayWindow(shot.display);
      overlays.push({ win, shot });
      win.on('closed', cancel);
    }
    for (const { event, listener } of displayListeners) screen.on(event as 'display-metrics-changed', listener);

    const prepared = Promise.all(overlays.map(({ win, shot }) => prepareOverlay(win, {
      image: shot.imageUrl,
      scaleFactor: shot.display.scaleFactor,
      hint: options.hint,
    })));
    prepared.catch(() => {});
    const ready = await Promise.race([prepared, outcome.then(() => null)]);
    if (ready === null || settled) return null;
    if (ready.some((ok) => !ok)) throw new Error('The overlay could not show the screen picture');

    for (const { win, shot } of overlays) {
      win.show();
      win.setBounds(shot.display.bounds);
    }
    const keyDisplay = displayAtPoint(overlays.map(({ shot }) => shot.display), options.cursor);
    const keyOverlay = overlays.find(({ shot }) => shot.display === keyDisplay) ?? overlays[0];
    if (process.platform === 'darwin') app.focus({ steal: true });
    keyOverlay.win.focus();
    keyOverlay.win.webContents.focus();
    try {
      escapeBound = globalShortcut.register(ESCAPE, cancel);
    } catch {
      escapeBound = false;
    }

    for (const { win, shot } of overlays) {
      void (win.webContents.executeJavaScript('window.__yobiRegion.result()') as Promise<unknown>).then((raw) => {
        const answer = parseOverlayAnswer(raw);
        if (answer.kind !== 'select') {
          cancel();
          return;
        }
        settle({ displayId: shot.display.id, rect: answer.rect, viewport: answer.viewport });
      }, cancel);
    }

    const selection = await outcome;
    if (selection) {
      try {
        options.beforeClose?.();
      } catch {
      }
    }
    return selection;
  } finally {
    settle(null);
    clearTimeout(timer);
    for (const { event, listener } of displayListeners) screen.removeListener(event as 'display-metrics-changed', listener);
    if (escapeBound) {
      try {
        globalShortcut.unregister(ESCAPE);
      } catch {
      }
    }
    for (const { win } of overlays) {
      if (!win.isDestroyed()) win.destroy();
    }
    sessionOpen = false;
  }
}
