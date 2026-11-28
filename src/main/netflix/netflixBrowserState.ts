import { normalizeBrowserChoice, type BrowserChoice } from '../externalBrowser/detectBrowsers';

/*
 * What Yobi last confirmed about Netflix in the user's browser (config `netflixBrowser`). The
 * browser is not running between reads, so the sign-in cannot be asked of it for the settings
 * card: this is updated when a sign-in finishes, when a read lands on the sign-in page, and on
 * sign-out or a change of browser. This computer's only: a restored backup keeps the current one.
 */

export interface NetflixProfile {
  /** Netflix's id of the profile: the `profile-selector+tile-<id>` on its "Who's watching?" screen. */
  id: string;
  name: string;
  /** The profile asks for a PIN, which Yobi does not enter. */
  locked: boolean;
}

export interface NetflixBrowserState {
  browser: BrowserChoice;
  /** The browser the profile folder was signed in with; another one cannot read its sign-in. */
  exe: string;
  profile: NetflixProfile | null;
  signedIn: boolean;
}

export const DEFAULT_NETFLIX_BROWSER: NetflixBrowserState = { browser: '', exe: '', profile: null, signedIn: false };

/** The browser profile folder the sign-in lives in, under userData. Factory reset deletes it. */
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
