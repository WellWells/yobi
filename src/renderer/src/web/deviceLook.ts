import { isThemePreference } from '../../../shared/themes';
import { isIosWebClient } from '../utils/webClient';
import { worksByFinger } from '../utils/touch';

const KEY = 'yobi-device-look';

interface DeviceLook {
  theme?: string;
  zoom?: number;
  motion?: boolean;
  sideBySide?: boolean;
}

let unstored: DeviceLook = {};

function read(): DeviceLook {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as DeviceLook | null;
    return { ...stored, ...unstored };
  } catch {
    return unstored;
  }
}

function keep(change: DeviceLook): boolean {
  const next = { ...read(), ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    unstored = {};
  } catch {
    unstored = next;
  }
  return true;
}

let computerTheme = 'auto';

export function noteComputerTheme(theme: string): void {
  computerTheme = theme;
}

export function deviceTheme(): string {
  const { theme } = read();
  return isThemePreference(theme) ? theme : (worksByFinger() ? 'auto' : computerTheme);
}

export function keepDeviceTheme(theme: string): boolean {
  return keep({ theme });
}

export function deviceZoom(): number {
  const { zoom } = read();
  return typeof zoom === 'number' && zoom >= 70 && zoom <= 200 ? zoom : 100;
}

export function keepDeviceZoom(zoom: number): boolean {
  return keep({ zoom });
}

export function deviceMotion(): boolean {
  return read().motion === true;
}

export function keepDeviceMotion(motion: boolean): boolean {
  return keep({ motion });
}

export function deviceSideBySide(): boolean {
  return read().sideBySide === true;
}

export function keepDeviceSideBySide(sideBySide: boolean): boolean {
  return keep({ sideBySide });
}

export const TOUCH_TEXT_SCALE = 112.5;
const IOS_BODY = 17;
const MAX_TEXT_SCALE = 160;

function iosBodySize(): number {
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;font:-apple-system-body';
  document.body.append(probe);
  const size = parseFloat(getComputedStyle(probe).fontSize);
  probe.remove();
  return size;
}

export function deviceTextScale(): number {
  if (!worksByFinger()) return 100;
  if (!isIosWebClient() || !CSS.supports('font', '-apple-system-body')) return TOUCH_TEXT_SCALE;
  return Math.min(MAX_TEXT_SCALE, Math.max(100, (TOUCH_TEXT_SCALE * iosBodySize()) / IOS_BODY));
}
