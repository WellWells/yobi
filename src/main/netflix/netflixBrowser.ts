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

export function netflixProfileDir(): string {
  return path.join(app.getPath('userData'), NETFLIX_PROFILE_FOLDER);
}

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

async function chosenBrowser(): Promise<{ browser: FoundBrowser | null; fellBack: boolean }> {
  const deps = defaultDetectDeps();
  const list = await detectBrowsers();
  const systemDefault = deps.platform === 'darwin' ? await macDefaultBrowserId(deps) : '';
  return resolveBrowserChoice(config.netflixBrowser.browser, list, deps, systemDefault);
}

async function browserInUse(): Promise<{ browser: FoundBrowser | null; fellBack: boolean; gone: boolean }> {
  const chosen = await chosenBrowser();
  const owner = config.netflixBrowser.exe;
  if (!owner || sameExe(chosen.browser?.exe, owner)) return { ...chosen, gone: false };
  const found = (await detectBrowsers()).find((browser) => sameExe(browser.exe, owner));
  return found ? { browser: found, fellBack: chosen.fellBack, gone: false } : { browser: null, fellBack: chosen.fellBack, gone: true };
}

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

export function recordNetflixSignIn(exe: string, profile: NetflixProfile): void {
  saveState({ exe, profile, signedIn: true });
  if (issue === 'pickProfile') issue = null;
  broadcastNetflixStatus();
}

export function markNetflixSignedOut(): void {
  if (!config.netflixBrowser.signedIn) return;
  saveState({ signedIn: false });
  broadcastNetflixStatus();
}

export async function wipeNetflixBrowserProfile(): Promise<void> {
  const dir = netflixProfileDir();
  await closeBrowser(dir);
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}

export async function signOutNetflix(): Promise<boolean> {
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

const pickedPaths = new Set<string>();

export function rememberPickedBrowser(choice: string): void {
  if (choice.startsWith('path:')) pickedPaths.add(choice);
}

export async function setNetflixBrowser(value: unknown): Promise<boolean> {
  const choice = normalizeBrowserChoice(value);
  if (choice === '' && value !== '') return false;
  if (choice.startsWith('path:') && choice !== config.netflixBrowser.browser && !pickedPaths.has(choice)) return false;
  saveState({ browser: choice });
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

export async function listNetflixBrowsers(): Promise<NetflixBrowserList> {
  const found = await detectBrowsers({ refresh: true });
  const browsers = await Promise.all(found.map((browser) => option(browser, `id:${browser.id}`)));
  const choice = config.netflixBrowser.browser;
  if (choice.startsWith('path:')) {
    const custom = await customBrowser(choice.slice(5), defaultDetectDeps());
    if (custom) browsers.push(await option(custom, choice));
  }
  const { browser } = await browserInUse();
  const selected = !browser ? '' : browser.custom ? choice : `id:${browser.id}`;
  return { browsers, selected };
}

export async function choiceForPickedFile(file: string, exe: string): Promise<string> {
  const listed = (await detectBrowsers()).find((browser) => browser.exe.toLowerCase() === exe.toLowerCase());
  return listed ? `id:${listed.id}` : `path:${file}`;
}
