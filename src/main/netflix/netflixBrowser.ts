import { app } from 'electron';
import { rm } from 'node:fs/promises';
import * as path from 'node:path';
import { config, saveConfig } from '../config';
import { FlowUserError } from '../flow/userError';
import { sendLog, sendToRenderer } from '../helpers';
import { closeBrowser } from '../externalBrowser/browserProcess';
import {
  customBrowser,
  defaultDetectDeps,
  detectBrowsers,
  macDefaultBrowserId,
  normalizeBrowserChoice,
  resolveBrowserChoice,
  type FoundBrowser,
} from '../externalBrowser/detectBrowsers';
import { IPC } from '../../shared/types';
import type { NetflixBrowserList, NetflixBrowserOption, SiteAccountIssue, SiteAccountStatus } from '../../shared/types';
import { NETFLIX_PROFILE_FOLDER } from './netflixBrowserState';
import type { NetflixBrowserState, NetflixProfile } from './netflixBrowserState';

/*
 * Netflix is read in the user's own Chromium browser, started by Yobi on a profile folder of its
 * own (`<userData>/netflix-browser`): Yobi's Electron has no DRM module, so Netflix's player never
 * hands it the subtitle list. This module owns which browser that is, the folder, and the status
 * the settings card shows (what Yobi last confirmed: the browser is not running between reads).
 * The folder belongs to one browser: another one cannot read its sign-in, so changing the browser
 * signs out.
 */

export function netflixProfileDir(): string {
  return path.join(app.getPath('userData'), NETFLIX_PROFILE_FOLDER);
}

/** Something to do that only lives while Yobi runs (the sign-in window is open, DRM is off in it). */
let issue: SiteAccountIssue | null = null;

export function setNetflixIssue(next: SiteAccountIssue | null): void {
  if (issue === next) return;
  issue = next;
  broadcastNetflixStatus();
}

export function netflixAccountStatus(): SiteAccountStatus {
  const state = config.netflixBrowser;
  const signedIn = state.signedIn && state.profile !== null;
  const shown = issue ?? (signedIn && state.profile?.locked ? 'pinLocked' : null);
  return {
    site: 'netflix',
    loggedIn: signedIn,
    ...(signedIn && state.profile?.name ? { profileName: state.profile.name } : {}),
    ...(shown ? { issue: shown } : {}),
  };
}

export function broadcastNetflixStatus(): void {
  sendToRenderer(IPC.SITE_ACCOUNT_STATUS_CHANGED, netflixAccountStatus());
}

function saveState(patch: Partial<NetflixBrowserState>): void {
  saveConfig({ netflixBrowser: { ...config.netflixBrowser, ...patch } });
}

function sameExe(a: string | undefined, b: string): boolean {
  if (!a) return false;
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** The browser the stored choice names, or the default; null when this computer has none. */
async function chosenBrowser(): Promise<{ browser: FoundBrowser | null; fellBack: boolean }> {
  const deps = defaultDetectDeps();
  const list = await detectBrowsers();
  const systemDefault = deps.platform === 'darwin' ? await macDefaultBrowserId(deps) : '';
  return resolveBrowserChoice(config.netflixBrowser.browser, list, deps, systemDefault);
}

/**
 * The browser reads and sign-ins start. The folder belongs to the browser it was signed in with,
 * and only the settings card changes that (signing out there), so while that browser is on this
 * computer it is the one, whatever the default is now. `gone`: it is not (uninstalled, or a
 * portable copy on a drive that is not plugged in).
 */
async function browserInUse(): Promise<{ browser: FoundBrowser | null; fellBack: boolean; gone: boolean }> {
  const chosen = await chosenBrowser();
  const owner = config.netflixBrowser.exe;
  if (!owner || sameExe(chosen.browser?.exe, owner)) return { ...chosen, gone: false };
  const found = (await detectBrowsers()).find((browser) => sameExe(browser.exe, owner));
  return found ? { browser: found, fellBack: chosen.fellBack, gone: false } : { browser: null, fellBack: chosen.fellBack, gone: true };
}

/**
 * The browser a read or a sign-in starts. A chosen browser that is gone falls back to the default
 * while nothing is signed in with it. Nothing here signs out or deletes the folder: the browser
 * signed in with being away is said, and the sign-in kept for when it is back. No browser at all
 * is the person's to fix (install Chrome or Edge).
 */
export async function netflixBrowser(): Promise<FoundBrowser> {
  const { browser, fellBack, gone } = await browserInUse();
  if (gone) {
    const owner = config.netflixBrowser.exe;
    throw new FlowUserError('flow.error.netflixBrowserStart', { browser: path.parse(owner).name }, `The browser Netflix was signed in with is not on this computer: ${owner}`);
  }
  if (fellBack) saveState({ browser: '' });
  if (!browser) {
    throw new FlowUserError('flow.error.netflixNoBrowser', {}, 'No browser that plays Netflix (Microsoft Edge, Google Chrome…) was found on this computer');
  }
  return browser;
}

/** The sign-in finished in the browser `exe`, on `profile`. */
export function recordNetflixSignIn(exe: string, profile: NetflixProfile): void {
  saveState({ exe, profile, signedIn: true });
  if (issue === 'pickProfile') issue = null;
  broadcastNetflixStatus();
}

/** A read landed on Netflix's sign-in page: the sign-in is gone (signed out elsewhere, expired). */
export function markNetflixSignedOut(): void {
  if (!config.netflixBrowser.signedIn) return;
  saveState({ signedIn: false });
  broadcastNetflixStatus();
}

/** Closes Yobi's browser and deletes its profile folder; the sign-in and the profile go with it. */
export async function wipeNetflixBrowserProfile(): Promise<void> {
  const dir = netflixProfileDir();
  await closeBrowser(dir);
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}

export async function signOutNetflix(): Promise<boolean> {
  // Signed out first: a read starting meanwhile is told to sign in, never opens the folder being deleted.
  saveState({ exe: '', profile: null, signedIn: false });
  issue = null;
  broadcastNetflixStatus();
  try {
    await wipeNetflixBrowserProfile();
    return true;
  } catch (err) {
    sendLog(`⚠️ [Netflix] Could not delete the browser profile folder: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

/** `path:` choices the main process's file picker returned, each after the program answered over the pipe. */
const pickedPaths = new Set<string>();

/** A `path:` choice that may be stored: one the file picker returned (or the release self-test names). */
export function rememberPickedBrowser(choice: string): void {
  if (choice.startsWith('path:')) pickedPaths.add(choice);
}

/**
 * Stores the browser the menu chose (`id:…`, `path:…` or '' = automatic); a different browser signs
 * out. A `path:` is a program Yobi will start, so only one the file picker returned (or the one
 * already stored) is taken, never any path the window hands over.
 */
export async function setNetflixBrowser(value: unknown): Promise<boolean> {
  const choice = normalizeBrowserChoice(value);
  if (choice === '' && value !== '') return false;
  if (choice.startsWith('path:') && choice !== config.netflixBrowser.browser && !pickedPaths.has(choice)) return false;
  saveState({ browser: choice });
  // Compared with the browser the folder was signed in with, which may be away (not the default).
  const owner = config.netflixBrowser.exe;
  const after = (await chosenBrowser()).browser;
  if (owner && !sameExe(after?.exe, owner)) await signOutNetflix();
  else broadcastNetflixStatus();
  return true;
}

const icons = new Map<string, string>();

async function iconOf(file: string): Promise<string> {
  const known = icons.get(file);
  if (known !== undefined) return known;
  let icon = '';
  try {
    icon = (await app.getFileIcon(file, { size: 'small' })).toDataURL();
  } catch {
    icon = '';
  }
  icons.set(file, icon);
  return icon;
}

async function option(browser: FoundBrowser, value: string): Promise<NetflixBrowserOption> {
  return { value, label: browser.label, icon: await iconOf(browser.iconPath), drm: browser.drm, custom: browser.custom };
}

/** The menu: every browser found (looked for again each time the menu is opened) and the one in use. */
export async function listNetflixBrowsers(): Promise<NetflixBrowserList> {
  const found = await detectBrowsers({ refresh: true });
  const browsers = await Promise.all(found.map((browser) => option(browser, `id:${browser.id}`)));
  const choice = config.netflixBrowser.browser;
  if (choice.startsWith('path:')) {
    const custom = await customBrowser(choice.slice(5), defaultDetectDeps());
    if (custom) browsers.push(await option(custom, choice));
  }
  // The browser reads use; none marked while the one signed in with is away.
  const { browser } = await browserInUse();
  const selected = !browser ? '' : browser.custom ? choice : `id:${browser.id}`;
  return { browsers, selected };
}

/** What a picked file is stored as: the listed browser it is an install of, else its path. */
export async function choiceForPickedFile(file: string, exe: string): Promise<string> {
  const listed = (await detectBrowsers()).find((browser) => browser.exe.toLowerCase() === exe.toLowerCase());
  return listed ? `id:${listed.id}` : `path:${file}`;
}
