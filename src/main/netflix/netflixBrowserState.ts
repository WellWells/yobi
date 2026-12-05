import { normalizeBrowserChoice, type BrowserChoice } from '../externalBrowser/detectBrowsers';

export interface NetflixProfile {
  id: string;
  name: string;
  locked: boolean;
}

export interface NetflixBrowserState {
  browser: BrowserChoice;
  exe: string;
  profile: NetflixProfile | null;
  signedIn: boolean;
}

export const DEFAULT_NETFLIX_BROWSER: NetflixBrowserState = { browser: '', exe: '', profile: null, signedIn: false };

export const NETFLIX_PROFILE_FOLDER = 'netflix-browser';

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function normalizeNetflixProfile(value: unknown): NetflixProfile | null {
  const raw = record(value);
  if (typeof raw.id !== 'string' || !/^[\w-]{1,80}$/.test(raw.id)) return null;
  return { id: raw.id, name: typeof raw.name === 'string' ? raw.name.slice(0, 100) : '', locked: raw.locked === true };
}

export function normalizeNetflixBrowser(value: unknown): NetflixBrowserState {
  const raw = record(value);
  const profile = normalizeNetflixProfile(raw.profile);
  return {
    browser: normalizeBrowserChoice(raw.browser),
    exe: typeof raw.exe === 'string' ? raw.exe : '',
    profile,
    signedIn: raw.signedIn === true && profile !== null,
  };
}
