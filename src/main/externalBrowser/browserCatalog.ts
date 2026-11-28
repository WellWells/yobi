/*
 * The Chromium browsers Yobi knows how to drive over the DevTools pipe, with where each one lives on
 * every platform. Names are the vendors' own (not translated). `drm` says whether the browser can
 * play Netflix out of the box: Brave ships with Widevine off per profile ('opt-in'), plain Chromium
 * has no CDM at all ('no') and is listed only so the menu can say why it cannot be picked.
 */

export type BrowserDrm = 'yes' | 'opt-in' | 'no';

export interface BrowserEntry {
  id: string;
  label: string;
  drm: BrowserDrm;
  /** Windows: the executable below one of the install roots (Program Files, x86, LocalAppData). */
  winRel?: string;
  /** macOS: bundle ids for Spotlight, and the .app name for the /Applications fallback. */
  bundleIds?: readonly string[];
  macApp?: string;
  /** Linux: command names in /usr/bin or on PATH. */
  linuxNames?: readonly string[];
}

export const BROWSER_CATALOG: readonly BrowserEntry[] = [
  {
    id: 'edge', label: 'Microsoft Edge', drm: 'yes',
    winRel: 'Microsoft\\Edge\\Application\\msedge.exe',
    bundleIds: ['com.microsoft.edgemac'], macApp: 'Microsoft Edge.app',
    linuxNames: ['microsoft-edge', 'microsoft-edge-stable'],
  },
  {
    id: 'chrome', label: 'Google Chrome', drm: 'yes',
    winRel: 'Google\\Chrome\\Application\\chrome.exe',
    bundleIds: ['com.google.Chrome'], macApp: 'Google Chrome.app',
    linuxNames: ['google-chrome', 'google-chrome-stable'],
  },
  {
    id: 'edge-beta', label: 'Microsoft Edge Beta', drm: 'yes',
    winRel: 'Microsoft\\Edge Beta\\Application\\msedge.exe',
    bundleIds: ['com.microsoft.edgemac.Beta'], macApp: 'Microsoft Edge Beta.app',
    linuxNames: ['microsoft-edge-beta'],
  },
  {
    id: 'edge-dev', label: 'Microsoft Edge Dev', drm: 'yes',
    winRel: 'Microsoft\\Edge Dev\\Application\\msedge.exe',
    bundleIds: ['com.microsoft.edgemac.Dev'], macApp: 'Microsoft Edge Dev.app',
    linuxNames: ['microsoft-edge-dev'],
  },
  {
    id: 'edge-canary', label: 'Microsoft Edge Canary', drm: 'yes',
    winRel: 'Microsoft\\Edge SxS\\Application\\msedge.exe',
    bundleIds: ['com.microsoft.edgemac.Canary'], macApp: 'Microsoft Edge Canary.app',
  },
  {
    id: 'chrome-beta', label: 'Google Chrome Beta', drm: 'yes',
    winRel: 'Google\\Chrome Beta\\Application\\chrome.exe',
    bundleIds: ['com.google.Chrome.beta'], macApp: 'Google Chrome Beta.app',
    linuxNames: ['google-chrome-beta'],
  },
  {
    id: 'chrome-dev', label: 'Google Chrome Dev', drm: 'yes',
    winRel: 'Google\\Chrome Dev\\Application\\chrome.exe',
    bundleIds: ['com.google.Chrome.dev'], macApp: 'Google Chrome Dev.app',
    linuxNames: ['google-chrome-unstable'],
  },
  {
    id: 'chrome-canary', label: 'Google Chrome Canary', drm: 'yes',
    winRel: 'Google\\Chrome SxS\\Application\\chrome.exe',
    bundleIds: ['com.google.Chrome.canary'], macApp: 'Google Chrome Canary.app',
  },
  {
    id: 'vivaldi', label: 'Vivaldi', drm: 'yes',
    winRel: 'Vivaldi\\Application\\vivaldi.exe',
    bundleIds: ['com.vivaldi.Vivaldi'], macApp: 'Vivaldi.app',
    linuxNames: ['vivaldi', 'vivaldi-stable'],
  },
  {
    id: 'opera', label: 'Opera', drm: 'yes',
    winRel: 'Programs\\Opera\\opera.exe',
    bundleIds: ['com.operasoftware.Opera'], macApp: 'Opera.app',
    linuxNames: ['opera'],
  },
  {
    id: 'opera-gx', label: 'Opera GX', drm: 'yes',
    winRel: 'Programs\\Opera GX\\opera.exe',
    bundleIds: ['com.operasoftware.OperaGX'], macApp: 'Opera GX.app',
  },
  {
    id: 'arc', label: 'Arc', drm: 'yes',
    bundleIds: ['company.thebrowser.Browser'], macApp: 'Arc.app',
  },
  {
    id: 'brave', label: 'Brave', drm: 'opt-in',
    winRel: 'BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    bundleIds: ['com.brave.Browser'], macApp: 'Brave Browser.app',
    linuxNames: ['brave-browser', 'brave'],
  },
  {
    id: 'chromium', label: 'Chromium', drm: 'no',
    winRel: 'Chromium\\Application\\chrome.exe',
    bundleIds: ['org.chromium.Chromium'], macApp: 'Chromium.app',
    linuxNames: ['chromium', 'chromium-browser'],
  },
];

export function catalogEntry(id: string): BrowserEntry | null {
  return BROWSER_CATALOG.find((entry) => entry.id === id) ?? null;
}

/** The catalog entry a Windows executable path is an install of, matched on its folder layout. */
export function entryForWindowsExe(exe: string): BrowserEntry | null {
  const lower = exe.toLowerCase();
  return BROWSER_CATALOG.find((entry) => entry.winRel && lower.endsWith(`\\${entry.winRel.toLowerCase()}`)) ?? null;
}

/** The catalog entry a macOS bundle id belongs to (Launch Services stores some ids lowercased). */
export function entryForBundleId(bundleId: string): BrowserEntry | null {
  const lower = bundleId.toLowerCase();
  return BROWSER_CATALOG.find((entry) => entry.bundleIds?.some((id) => id.toLowerCase() === lower)) ?? null;
}
