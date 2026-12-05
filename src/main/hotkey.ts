import { globalShortcut } from 'electron';
import { comboOverlaps, toAccelerator } from '../shared/shortcuts';

export type HotkeySlot = 'main' | 'quickExport' | 'region';

const registered = new Map<HotkeySlot, string>();
let _paused = false;

export function setHotkeyPaused(paused: boolean): void {
  _paused = paused;
}

export function isHotkeyPaused(): boolean {
  return _paused;
}

const HOTKEY_DEBOUNCE_MS = 1_000;

export function registerHotkey(slot: HotkeySlot, accelerator: string, handler: () => void): boolean {
  const previous = registered.get(slot);
  if (previous) {
    try {
      globalShortcut.unregister(previous);
    } catch {
    }
    registered.delete(slot);
  }

  const target = toAccelerator(accelerator.trim(), process.platform === 'darwin');
  if (!target) return true;

  let lastTrigger = 0;

  let ok = false;
  try {
    ok = globalShortcut.register(target, () => {
      if (_paused) return;
      const now = Date.now();
      if (now - lastTrigger < HOTKEY_DEBOUNCE_MS) return;
      lastTrigger = now;
      handler();
    });
  } catch {
    ok = false;
  }

  if (ok) {
    registered.set(slot, target);
  }

  return ok;
}

export function isSamePress(a: string, b: string): boolean {
  return comboOverlaps(a, b, process.platform === 'darwin');
}

export function wouldCollide(next: string, currentOwn: string, ...otherSlots: string[]): boolean {
  if (isSamePress(next, currentOwn)) return false;
  return otherSlots.some((other) => isSamePress(next, other));
}

export function releaseHotkeySlots(): void {
  for (const accelerator of registered.values()) {
    try {
      globalShortcut.unregister(accelerator);
    } catch {
    }
  }
  registered.clear();
}

export function ownsAccelerator(accelerator: string): boolean {
  const target = toAccelerator(accelerator.trim(), process.platform === 'darwin');
  if (!target) return false;
  try {
    return globalShortcut.isRegistered(target);
  } catch {
    return false;
  }
}

export function unregisterAll(): void {
  globalShortcut.unregisterAll();
  registered.clear();
}
