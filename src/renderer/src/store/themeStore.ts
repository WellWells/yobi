import { create } from 'zustand';
import { applyRootThemeVars, crossFade } from '../theme';
import { NATIVE_THEMES, isThemePreference, themeDef } from '../../../shared/themes';
import type { Theme, ThemePreference } from '../../../shared/themes';
import { nativePlatform } from '../utils/webClient';

export type { Theme, ThemePreference };

const THEME_STORAGE_KEY = 'yobi-theme';
const MOTION_STORAGE_KEY = 'yobi-backdrop-motion';

interface ThemeState {
  preference: ThemePreference;
  theme: Theme;
  motion: boolean;
  setTheme: (preference: ThemePreference) => void;
  previewTheme: (preference: ThemePreference | null) => void;
  setMotion: (motion: boolean) => void;
}

export function resolveThemePreference(raw: string | null | undefined): ThemePreference {
  return isThemePreference(raw) ? raw : 'auto';
}

function resolveTheme(preference: ThemePreference): Theme {
  const mode = preference !== 'auto' ? preference
    : window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const platform = nativePlatform();
  return platform && (mode === 'light' || mode === 'dark') ? NATIVE_THEMES[platform][mode] : mode;
}

export type WindowPresence = 'focused' | 'visible' | 'hidden';

export function backdropMotionState(theme: Theme, motion: boolean, presence: WindowPresence): 'on' | 'idle' | 'paused' | null {
  if (!motion || themeDef(theme).backdrop === undefined) return null;
  if (presence === 'hidden') return 'paused';
  return presence === 'focused' ? 'on' : 'idle';
}

function applyBackdropMotion(theme: Theme, motion: boolean): void {
  const presence: WindowPresence = document.visibilityState !== 'visible' ? 'hidden' : document.hasFocus() ? 'focused' : 'visible';
  const state = backdropMotionState(theme, motion, presence);
  const root = document.documentElement;
  if (state) root.setAttribute('data-backdrop-motion', state);
  else root.removeAttribute('data-backdrop-motion');
}

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
  }
}

let currentMotion = readStored(MOTION_STORAGE_KEY) !== 'off';

function paintTheme(theme: Theme): void {
  applyRootThemeVars(theme);
  applyBackdropMotion(theme, currentMotion);
}

let wanted: Theme;
let fading = false;

async function showTheme(preference: ThemePreference): Promise<void> {
  wanted = resolveTheme(preference);
  if (fading) return;
  fading = true;
  try {
    while (useThemeStore.getState().theme !== wanted) {
      await crossFade(() => {
        paintTheme(wanted);
        useThemeStore.setState({ theme: wanted });
      });
    }
  } finally {
    fading = false;
  }
}

function initialTheme(): Pick<ThemeState, 'preference' | 'theme'> {
  const preference = resolveThemePreference(readStored(THEME_STORAGE_KEY));
  const theme = resolveTheme(preference);
  paintTheme(theme);
  return { preference, theme };
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  ...initialTheme(),
  motion: currentMotion,

  setTheme: (preference: ThemePreference) => {
    writeStored(THEME_STORAGE_KEY, preference);
    set({ preference });
    void showTheme(preference);
    window.electronAPI.updateTheme(preference).catch(() => {});
  },

  previewTheme: (preference: ThemePreference | null) => {
    void showTheme(preference ?? get().preference);
  },

  setMotion: (motion: boolean) => {
    adoptMotion(motion);
    window.electronAPI.updateBackdropMotion(motion).catch(() => {});
  },
}));

function adoptMotion(motion: boolean): void {
  currentMotion = motion;
  writeStored(MOTION_STORAGE_KEY, motion ? 'on' : 'off');
  applyBackdropMotion(useThemeStore.getState().theme, motion);
  if (useThemeStore.getState().motion !== motion) useThemeStore.setState({ motion });
}

function refreshBackdropMotion(): void {
  applyBackdropMotion(useThemeStore.getState().theme, currentMotion);
}

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (useThemeStore.getState().preference === 'auto') void showTheme('auto');
});
window.addEventListener('focus', refreshBackdropMotion);
window.addEventListener('blur', refreshBackdropMotion);
document.addEventListener('visibilitychange', refreshBackdropMotion);

export function adoptTheme(raw: string | null | undefined, atOnce = false): void {
  const preference = resolveThemePreference(raw);
  writeStored(THEME_STORAGE_KEY, preference);
  if (preference === useThemeStore.getState().preference) return;
  useThemeStore.setState({ preference });
  if (!atOnce) {
    void showTheme(preference);
    return;
  }
  const theme = resolveTheme(preference);
  paintTheme(theme);
  useThemeStore.setState({ theme });
}

export function initThemeFromConfig(): void {
  window.electronAPI.getTheme().then(adoptTheme).catch(() => { });
  window.electronAPI.getBackdropMotion().then((moves) => adoptMotion(moves !== false)).catch(() => { });
}
