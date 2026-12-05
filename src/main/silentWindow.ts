import type { BrowserWindow } from 'electron';

export const SILENT_WEB_PREFERENCES = {
  autoplayPolicy: 'document-user-activation-required',
} as const;

export function muteWindow(win: BrowserWindow, muted = true): void {
  try {
    if (!win.isDestroyed()) win.webContents.setAudioMuted(muted);
  } catch {
  }
}

const OFFSCREEN_COORD = -10_000;

function hidesWithOpacity(): boolean {
  return process.platform !== 'win32';
}

export function hideBeforeMapping(win: BrowserWindow): void {
  try {
    if (win.isDestroyed()) return;
    if (hidesWithOpacity()) win.setOpacity(0);
    else win.setPosition(OFFSCREEN_COORD, OFFSCREEN_COORD);
  } catch {
  }
}

export function parkWindowOffscreen(win: BrowserWindow): void {
  try {
    if (win.isDestroyed()) return;
    if (hidesWithOpacity()) win.setOpacity(0);
    win.setPosition(OFFSCREEN_COORD, OFFSCREEN_COORD);
    win.setIgnoreMouseEvents(true);
  } catch {
  }
}

export function unparkWindow(win: BrowserWindow): void {
  try {
    if (win.isDestroyed()) return;
    win.setIgnoreMouseEvents(false);
    if (hidesWithOpacity()) win.setOpacity(1);
  } catch {
  }
}
