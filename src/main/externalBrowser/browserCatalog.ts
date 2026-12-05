export type BrowserDrm = 'yes' | 'opt-in' | 'no';

export interface BrowserEntry {
  id: string;
  label: string;
  drm: BrowserDrm;
  winRel?: string;
  bundleIds?: readonly string[];
  macApp?: string;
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

export function entryForWindowsExe(exe: string): BrowserEntry | null {
  const lower = exe.toLowerCase();
  return BROWSER_CATALOG.find((entry) => entry.winRel && lower.endsWith(`\\${entry.winRel.toLowerCase()}`)) ?? null;
}

export function entryForBundleId(bundleId: string): BrowserEntry | null {
  const lower = bundleId.toLowerCase();
  return BROWSER_CATALOG.find((entry) => entry.bundleIds?.some((id) => id.toLowerCase() === lower)) ?? null;
}
