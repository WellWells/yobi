import { screen, type BrowserWindow } from 'electron';
import { config, saveConfig } from './config';
import type { WindowBounds } from './configTypes';

const SAVE_DEBOUNCE_MS = 400;

const MIN_VISIBLE_PX = 80;

export const DEFAULT_WINDOW_SIZE = { width: 1_100, height: 700 } as const;

function isReachable(bounds: WindowBounds): boolean {
  return screen.getAllDisplays().some(({ workArea }) => {
    const overlapX = Math.min(bounds.x + bounds.width, workArea.x + workArea.width) - Math.max(bounds.x, workArea.x);
    const overlapY = Math.min(bounds.y + bounds.height, workArea.y + workArea.height) - Math.max(bounds.y, workArea.y);
    return overlapX >= MIN_VISIBLE_PX && overlapY >= MIN_VISIBLE_PX;
  });
}

export function restoredWindowOptions(): { width: number; height: number; x?: number; y?: number } {
  const saved = config.windowBounds;
  if (!saved) return { ...DEFAULT_WINDOW_SIZE };
  const size = { width: saved.width, height: saved.height };
  if (!isReachable(saved)) return size;
  return { ...size, x: saved.x, y: saved.y };
}

export function shouldStartMaximized(): boolean {
  return config.windowBounds?.maximized === true;
}

export function trackWindowBounds(win: BrowserWindow): () => void {
  let timer: NodeJS.Timeout | null = null;

  const capture = (): void => {
    if (win.isDestroyed() || win.isMinimized()) return;
    const { x, y, width, height } = win.getNormalBounds();
    const next: WindowBounds = { x, y, width, height, maximized: win.isMaximized() };
    const prev = config.windowBounds;
    if (prev
      && prev.x === next.x && prev.y === next.y
      && prev.width === next.width && prev.height === next.height
      && prev.maximized === next.maximized) return;
    saveConfig({ windowBounds: next });
  };

  const scheduleCapture = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(capture, SAVE_DEBOUNCE_MS);
  };

  win.on('resize', scheduleCapture);
  win.on('move', scheduleCapture);
  win.on('maximize', scheduleCapture);
  win.on('unmaximize', scheduleCapture);
  win.on('close', () => {
    if (timer) clearTimeout(timer);
    timer = null;
    capture();
  });

  return () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
}
