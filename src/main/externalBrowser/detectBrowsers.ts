import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { BROWSER_CATALOG, catalogEntry, entryForBundleId, entryForWindowsExe, type BrowserDrm, type BrowserEntry } from './browserCatalog';

/*
 * Finds the Chromium browsers on this computer without asking the user for a path. Windows reads
 * the browsers the system registered for "Default apps" (StartMenuInternet), then the standard
 * install folders; macOS asks Spotlight by bundle id, then /Applications; Linux looks in the usual
 * bin folders and on PATH. The result is cached until Yobi restarts or the menu asks again.
 */

export interface FoundBrowser {
  /** Catalog id, or 'custom' for one the user picked with the file picker. */
  id: string;
  label: string;
  /** What is started. */
  exe: string;
  /** What the menu takes the icon from: the .app on macOS, the executable elsewhere. */
  iconPath: string;
  drm: BrowserDrm;
  custom: boolean;
}

/** The stored choice: '' = automatic, `id:<catalog id>`, or `path:<exe or .app>` for a custom pick. */
export type BrowserChoice = '' | `id:${string}` | `path:${string}`;

export interface DetectDeps {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  home: string;
  exists: (file: string) => boolean;
  /** Runs a program and returns its stdout, or '' when it fails. */
  run: (command: string, args: readonly string[]) => Promise<string>;
}

const RUN_TIMEOUT_MS = 5_000;
const START_MENU_KEYS = [
  'HKLM\\SOFTWARE\\Clients\\StartMenuInternet',
  'HKCU\\SOFTWARE\\Clients\\StartMenuInternet',
  'HKLM\\SOFTWARE\\WOW6432Node\\Clients\\StartMenuInternet',
] as const;
const LINUX_DIRS = ['/usr/bin', '/usr/local/bin', '/snap/bin'];

function runQuiet(command: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile(command, [...args], { windowsHide: true, timeout: RUN_TIMEOUT_MS, encoding: 'utf8' }, (err, stdout) => {
      resolve(err ? '' : String(stdout));
    });
  });
}

export function defaultDetectDeps(): DetectDeps {
  return { platform: process.platform, env: process.env, home: os.homedir(), exists: existsSync, run: runQuiet };
}

/**
 * `reg query <StartMenuInternet> /s` → the executable of every registered browser. The value name
 * of a key's default value is localized ("(Default)" in English), so it is not matched: the first
 * string value under each `shell\open\command` key is the command line.
 */
export function parseStartMenuInternet(stdout: string): string[] {
  const exes: string[] = [];
  let inCommand = false;
  for (const line of stdout.split(/\r?\n/)) {
    if (/^HKEY_/i.test(line)) {
      inCommand = /\\shell\\open\\command$/i.test(line.trim());
      continue;
    }
    if (!inCommand) continue;
    const value = /^\s+.*? {4}REG_(?:EXPAND_)?SZ {4}(.*)$/.exec(line)?.[1]?.trim();
    if (!value) continue;
    inCommand = false;
    const exe = value.startsWith('"') ? value.slice(1, value.indexOf('"', 1) > 0 ? value.indexOf('"', 1) : undefined) : /^.*?\.exe/i.exec(value)?.[0];
    if (exe) exes.push(exe.trim());
  }
  return exes;
}

function expandVars(value: string, env: NodeJS.ProcessEnv): string {
  return value.replace(/%([^%]+)%/g, (whole, name: string) => {
    const key = Object.keys(env).find((k) => k.toUpperCase() === name.toUpperCase());
    return key && env[key] !== undefined ? String(env[key]) : whole;
  });
}

function found(entry: BrowserEntry, exe: string, iconPath: string): FoundBrowser {
  return { id: entry.id, label: entry.label, exe, iconPath, drm: entry.drm, custom: false };
}

async function detectWindows(deps: DetectDeps): Promise<FoundBrowser[]> {
  const outputs = await Promise.all(START_MENU_KEYS.map((key) => deps.run('reg', ['query', key, '/s'])));
  const registered = outputs.flatMap(parseStartMenuInternet).map((exe) => expandVars(exe, deps.env));
  const roots = [deps.env.ProgramFiles, deps.env['ProgramFiles(x86)'], deps.env.LOCALAPPDATA].filter((d): d is string => Boolean(d));
  const list: FoundBrowser[] = [];
  for (const entry of BROWSER_CATALOG) {
    if (!entry.winRel) continue;
    const winRel = entry.winRel;
    const exe = registered.find((candidate) => entryForWindowsExe(candidate)?.id === entry.id && deps.exists(candidate))
      ?? roots.map((root) => path.win32.join(root, winRel)).find((candidate) => deps.exists(candidate));
    if (exe) list.push(found(entry, exe, exe));
  }
  return list;
}

interface MacBundle { executable: string; bundleId: string; name: string }

/** The executable, bundle id and display name of a macOS .app, from its Info.plist. */
export async function macBundleInfo(appPath: string, deps: Pick<DetectDeps, 'run' | 'exists'>): Promise<MacBundle | null> {
  const json = await deps.run('plutil', ['-convert', 'json', '-o', '-', path.posix.join(appPath, 'Contents', 'Info.plist')]);
  let info: Record<string, unknown> = {};
  try { info = JSON.parse(json) as Record<string, unknown>; } catch { info = {}; }
  const fallback = path.posix.basename(appPath).replace(/\.app$/i, '');
  const name = typeof info.CFBundleExecutable === 'string' && info.CFBundleExecutable ? info.CFBundleExecutable : fallback;
  const executable = path.posix.join(appPath, 'Contents', 'MacOS', name);
  if (!deps.exists(executable)) return null;
  const display = [info.CFBundleDisplayName, info.CFBundleName].find((v): v is string => typeof v === 'string' && v.trim() !== '');
  return { executable, bundleId: typeof info.CFBundleIdentifier === 'string' ? info.CFBundleIdentifier : '', name: display ?? fallback };
}

/** Spotlight hits for a bundle id: installed copies first, never the Trash. */
export function pickMdfindHit(stdout: string, home: string): string | null {
  const hits = stdout.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.endsWith('.app') && !line.includes('/.Trash/'));
  const installed = hits.find((hit) => hit.startsWith('/Applications/') || hit.startsWith(`${home}/Applications/`));
  return installed ?? hits[0] ?? null;
}

async function detectMac(deps: DetectDeps): Promise<FoundBrowser[]> {
  const entries = BROWSER_CATALOG.filter((entry) => entry.bundleIds?.length);
  const results = await Promise.all(entries.map(async (entry) => {
    let appPath: string | null = null;
    for (const id of entry.bundleIds ?? []) {
      const hit = pickMdfindHit(await deps.run('mdfind', [`kMDItemCFBundleIdentifier == '${id}'`]), deps.home);
      if (hit && deps.exists(hit)) { appPath = hit; break; }
    }
    appPath ??= entry.macApp
      ? ['/Applications', path.posix.join(deps.home, 'Applications')].map((dir) => path.posix.join(dir, entry.macApp as string)).find((p) => deps.exists(p)) ?? null
      : null;
    if (!appPath) return null;
    const bundle = await macBundleInfo(appPath, deps);
    return bundle ? found(entry, bundle.executable, appPath) : null;
  }));
  return results.filter((browser): browser is FoundBrowser => browser !== null);
}

function detectLinux(deps: DetectDeps): FoundBrowser[] {
  const pathDirs = (deps.env.PATH ?? '').split(':').filter(Boolean);
  const dirs = [...new Set([...LINUX_DIRS, ...pathDirs])];
  const list: FoundBrowser[] = [];
  for (const entry of BROWSER_CATALOG) {
    const exe = (entry.linuxNames ?? []).flatMap((name) => dirs.map((dir) => path.posix.join(dir, name))).find((p) => deps.exists(p));
    if (exe) list.push(found(entry, exe, exe));
  }
  return list;
}

export async function detectBrowsersWith(deps: DetectDeps): Promise<FoundBrowser[]> {
  if (deps.platform === 'win32') return detectWindows(deps);
  if (deps.platform === 'darwin') return detectMac(deps);
  return detectLinux(deps);
}

let cached: Promise<FoundBrowser[]> | null = null;

/** The browsers on this computer; `refresh` looks again (the settings menu does when it opens). */
export function detectBrowsers(opts: { refresh?: boolean } = {}): Promise<FoundBrowser[]> {
  if (!cached || opts.refresh) cached = detectBrowsersWith(defaultDetectDeps()).catch(() => []);
  return cached;
}

/** macOS: the catalog id of the system's default web browser, or ''. */
export async function macDefaultBrowserId(deps: Pick<DetectDeps, 'run' | 'home'>): Promise<string> {
  const plist = path.posix.join(deps.home, 'Library', 'Preferences', 'com.apple.LaunchServices', 'com.apple.launchservices.secure.plist');
  const json = await deps.run('plutil', ['-convert', 'json', '-o', '-', plist]);
  try {
    const handlers = (JSON.parse(json) as { LSHandlers?: Array<Record<string, unknown>> }).LSHandlers ?? [];
    const https = handlers.find((h) => h.LSHandlerURLScheme === 'https') ?? handlers.find((h) => h.LSHandlerURLScheme === 'http');
    const bundleId = typeof https?.LSHandlerRoleAll === 'string' ? https.LSHandlerRoleAll : '';
    return bundleId ? entryForBundleId(bundleId)?.id ?? '' : '';
  } catch {
    return '';
  }
}

/**
 * The browser used when the user has not picked one. Windows always has Edge. Elsewhere the system's
 * default browser wins when it can play Netflix, then Chrome, then Edge. One that needs Widevine
 * switched on comes last; one that cannot play Netflix is never picked.
 */
export function pickDefaultBrowser(list: readonly FoundBrowser[], platform: NodeJS.Platform, systemDefaultId = ''): FoundBrowser | null {
  const byId = (id: string): FoundBrowser | undefined => list.find((b) => b.id === id && b.drm === 'yes');
  const order = platform === 'win32' ? ['edge', 'chrome'] : [systemDefaultId, 'chrome', 'edge'];
  for (const id of order) {
    const hit = id ? byId(id) : undefined;
    if (hit) return hit;
  }
  return list.find((b) => b.drm === 'yes') ?? list.find((b) => b.drm === 'opt-in') ?? null;
}

function titleCase(name: string): string {
  return name ? `${name[0].toUpperCase()}${name.slice(1)}` : name;
}

/** A browser the user picked with the file picker: an .exe (or a Linux binary) or a macOS .app. */
export async function customBrowser(file: string, deps: DetectDeps): Promise<FoundBrowser | null> {
  if (!deps.exists(file)) return null;
  if (deps.platform === 'darwin' && /\.app\/?$/i.test(file)) {
    const appPath = file.replace(/\/$/, '');
    const bundle = await macBundleInfo(appPath, deps);
    if (!bundle) return null;
    const entry = bundle.bundleId ? entryForBundleId(bundle.bundleId) : null;
    return { id: 'custom', label: entry?.label ?? bundle.name, exe: bundle.executable, iconPath: appPath, drm: entry?.drm ?? 'yes', custom: true };
  }
  const entry = deps.platform === 'win32' ? entryForWindowsExe(file) : null;
  const base = (deps.platform === 'win32' ? path.win32 : path.posix).basename(file).replace(/\.exe$/i, '');
  // Whether an unknown browser can play Netflix is asked at sign-in, so it is not ruled out here.
  return { id: 'custom', label: entry?.label ?? titleCase(base), exe: file, iconPath: file, drm: entry?.drm ?? 'yes', custom: true };
}

export interface ResolvedBrowser {
  browser: FoundBrowser | null;
  /** The stored choice is gone (uninstalled, the custom file deleted) and the default stood in. */
  fellBack: boolean;
}

/** The browser a stored choice names, or the default when there is no choice or it is gone. */
export async function resolveBrowserChoice(
  choice: BrowserChoice,
  list: readonly FoundBrowser[],
  deps: DetectDeps = defaultDetectDeps(),
  systemDefaultId = '',
): Promise<ResolvedBrowser> {
  const fallback = (): FoundBrowser | null => pickDefaultBrowser(list, deps.platform, systemDefaultId);
  if (choice.startsWith('id:')) {
    const id = choice.slice(3);
    const hit = list.find((b) => b.id === id && catalogEntry(id));
    return hit ? { browser: hit, fellBack: false } : { browser: fallback(), fellBack: true };
  }
  if (choice.startsWith('path:')) {
    const custom = await customBrowser(choice.slice(5), deps);
    return custom ? { browser: custom, fellBack: false } : { browser: fallback(), fellBack: true };
  }
  return { browser: fallback(), fellBack: false };
}

/** A stored value this version understands, or '' (automatic). */
export function normalizeBrowserChoice(value: unknown): BrowserChoice {
  if (typeof value !== 'string') return '';
  if (value.startsWith('id:') && catalogEntry(value.slice(3))) return value as BrowserChoice;
  if (value.startsWith('path:') && value.length > 5) return value as BrowserChoice;
  return '';
}
