import { getMainWindow, sendLog, sendWebNotification } from '../helpers';
import { getLangCache, t } from '../i18n';
import { showOpenDialogForWin } from '../ipc/context';
import { localizeStepError } from '../flow/userError';
import { withBrowserPage } from '../externalBrowser/browserPage';
import { BrowserLaunchError, acquireBrowser, probeBrowser } from '../externalBrowser/browserProcess';
import { BrowserClosedError } from '../externalBrowser/cdpPipe';
import { customBrowser, defaultDetectDeps } from '../externalBrowser/detectBrowsers';
import { SitePageTimeout, type SitePage } from '../sitePage';
import { SITE_CONNECTOR_ROWS } from '../../shared/siteConnectors';
import type { NetflixBrowserPick } from '../../shared/types';
import { choiceForPickedFile, netflixBrowser, netflixProfileDir, recordNetflixSignIn, rememberPickedBrowser, setNetflixIssue } from './netflixBrowser';
import { normalizeNetflixProfile, type NetflixProfile } from './netflixBrowserState';
import { NETFLIX_BLOCKED_URLS, NETFLIX_PROFILES_URL, PAGE_PROFILE, SKIP_LEFT_PAGE, leavePageFor } from './netflixPage';

const NETFLIX = SITE_CONNECTOR_ROWS.find((row) => row.site === 'netflix');
const LOGIN_URL = NETFLIX?.loginUrl ?? 'https://www.netflix.com/login';
const SIGNED_IN_PROBE = NETFLIX?.signedInProbe ?? '';
const BROWSE_URL = 'https://www.netflix.com/browse';
const SIGN_IN_MS = 15 * 60_000;
const POLL_MS = 2_000;
const NO_GATE_MS = 15_000;
const CLOSED_CHECK_MS = 30_000;

interface SignInState {
  path: string;
  tiles: number;
  status: number;
  drm: boolean | null;
  profile: NetflixProfile | null;
}

function stateScript(askDrm: boolean): string {
  return `(async () => {
    var out = { path: location.pathname, tiles: 0, status: 0, drm: null, profile: null };
    if (!/(^|\\.)netflix\\.com$/i.test(location.hostname) || document.readyState === 'loading') return JSON.stringify(out);
    out.tiles = document.querySelectorAll('[data-uia^="profile-selector+tile-"]').length;
    try { out.status = (await fetch(${JSON.stringify(SIGNED_IN_PROBE)}, { credentials: 'include' })).status; } catch (e) {}
    if (${askDrm ? 'true' : 'false'}) {
      try {
        await navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{ initDataTypes: ['cenc'], videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42E01E"' }] }]);
        out.drm = true;
      } catch (e) { out.drm = false; }
    }
    out.profile = ${PAGE_PROFILE};
    return JSON.stringify(out);
  })()`;
}

export function parseSignInState(text: unknown): SignInState | null {
  if (typeof text !== 'string') return null;
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    return {
      path: typeof raw.path === 'string' ? raw.path : '',
      tiles: typeof raw.tiles === 'number' ? raw.tiles : 0,
      status: typeof raw.status === 'number' ? raw.status : 0,
      drm: typeof raw.drm === 'boolean' ? raw.drm : null,
      profile: normalizeNetflixProfile(raw.profile),
    };
  } catch {
    return null;
  }
}

export function signInStep(state: SignInState, memory: { sawGate: boolean; signedInAt: number }, now: number): 'signIn' | 'pickProfile' | 'chosen' | 'wait' {
  const signedIn = state.status === 200 || state.status === 404;
  if (!signedIn) {
    memory.signedInAt = 0;
    return 'signIn';
  }
  if (!memory.signedInAt) memory.signedInAt = now;
  if (state.tiles > 0) {
    memory.sawGate = true;
    return 'pickProfile';
  }
  if (!state.profile) return 'wait';
  return memory.sawGate || now - memory.signedInAt >= NO_GATE_MS ? 'chosen' : 'wait';
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let running: Promise<boolean> | null = null;

export function openNetflixSignIn(mode: 'signIn' | 'switchProfile'): Promise<boolean> {
  running ??= runSignIn(mode).finally(() => { running = null; });
  return running;
}

interface SignInProgress {
  recorded: NetflixProfile | null;
  drmOk: boolean;
}

async function pollState(page: SitePage, askDrm: boolean): Promise<SignInState | null> {
  return parseSignInState(await page.evaluate(stateScript(askDrm)).catch((err: unknown) => {
    if (err instanceof BrowserClosedError || err instanceof SitePageTimeout) throw err;
    return null;
  }));
}

async function profileInUse(exe: string): Promise<NetflixProfile | null> {
  return withBrowserPage(
    { exe, profileDir: netflixProfileDir(), url: BROWSE_URL, blockedUrls: NETFLIX_BLOCKED_URLS, readMs: CLOSED_CHECK_MS, site: 'Netflix' },
    undefined,
    async (page) => {
      let agreed = 0;
      for (;;) {
        await delay(POLL_MS);
        const state = await pollState(page, false);
        if (!state) continue;
        if (state.status === 401 || state.tiles > 0) return null;
        const signedIn = state.status === 200 || state.status === 404;
        agreed = signedIn && state.profile ? agreed + 1 : 0;
        if (agreed >= 2) return state.profile;
      }
    },
  ).catch(() => null);
}

async function profileAfterClose(exe: string, progress: SignInProgress): Promise<NetflixProfile | null> {
  if (progress.recorded) return progress.recorded;
  sendLog('🚪 [Netflix] The sign-in window was closed; reading in a hidden page whether it was closed after signing in');
  const profile = await profileInUse(exe);
  if (profile) recordNetflixSignIn(exe, profile);
  return profile;
}

async function runSignIn(mode: 'signIn' | 'switchProfile'): Promise<boolean> {
  const strings = getLangCache();
  let exe = '';
  let label = '';
  const progress: SignInProgress = { recorded: null, drmOk: false };
  try {
    const browser = await netflixBrowser();
    label = browser.label;
    exe = browser.exe;
    sendLog(`🔑 [Netflix] Opening ${mode === 'signIn' ? 'the sign-in' : 'the profile screen'} in ${browser.label}`);
    const hold = await acquireBrowser(exe, netflixProfileDir());
    const profile = await withBrowserPage(
      { exe, profileDir: netflixProfileDir(), url: mode === 'signIn' ? LOGIN_URL : NETFLIX_PROFILES_URL, visible: true, readMs: SIGN_IN_MS, site: 'Netflix' },
      undefined,
      async (page) => {
        const memory = { sawGate: false, signedInAt: 0 };
        let toldToPick = false;
        for (;;) {
          await delay(POLL_MS);
          const state = await pollState(page, !progress.drmOk);
          if (!state) continue;
          if (state.drm === true) progress.drmOk = true;
          if (state.drm === false) setNetflixIssue('drmMissing');
          if (progress.recorded) {
            if (progress.drmOk) return progress.recorded;
            continue;
          }
          const step = signInStep(state, memory, Date.now());
          if (step === 'pickProfile' && !toldToPick) {
            toldToPick = true;
            setNetflixIssue('pickProfile');
            sendWebNotification(t(strings, 'notify.netflixPickProfile.title'), t(strings, 'notify.netflixPickProfile.body'), 'info');
          }
          if (step !== 'chosen') continue;
          await page.evaluate(leavePageFor(BROWSE_URL)).catch(() => undefined);
          await delay(POLL_MS);
          const after = parseSignInState(await page.waitFor(`(() => {
            ${SKIP_LEFT_PAGE}
            if (document.readyState !== 'complete' || location.pathname.indexOf('/browse') !== 0) return null;
            return ${stateScript(false)};
          })()`, 30_000).catch(() => null));
          if (!after?.profile || after.tiles > 0) continue;
          progress.recorded = after.profile;
          recordNetflixSignIn(exe, progress.recorded);
          if (!progress.drmOk) continue;
          return progress.recorded;
        }
      },
    ).catch(async (err: unknown) => {
      const kept = err instanceof BrowserClosedError ? await profileAfterClose(exe, progress) : null;
      if (!kept) throw err;
      return kept;
    }).finally(() => hold.release());
    if (progress.drmOk) setNetflixIssue(null);
    sendLog(`✅ [Netflix] Signed in; Yobi reads with the profile "${profile.name}"`);
    sendWebNotification(t(strings, 'notify.signedIn.title'), t(strings, 'notify.netflixSignedIn.body', { name: profile.name }), 'success');
    return true;
  } catch (err) {
    if (err instanceof BrowserClosedError || err instanceof SitePageTimeout) {
      sendLog(err instanceof SitePageTimeout ? '⌛ [Netflix] The sign-in window was left open too long and was closed' : '🚪 [Netflix] The sign-in window was closed');
      setNetflixIssue(null);
      return false;
    }
    sendLog(`⚠️ [Netflix] Sign-in failed: ${err instanceof Error ? err.message : String(err)}`);
    const why = err instanceof BrowserLaunchError
      ? t(strings, 'flow.error.netflixBrowserStart', { browser: label })
      : localizeStepError(err, strings);
    sendWebNotification(t(strings, 'notify.netflixSignInFailed.title'), why, 'error');
    setNetflixIssue(null);
    return false;
  }
}

export async function pickCustomBrowser(): Promise<NetflixBrowserPick> {
  const strings = getLangCache();
  const platform = process.platform;
  const filters = platform === 'win32'
    ? [{ name: t(strings, 'settings.mcp.netflix.browser.pickFilter'), extensions: ['exe'] }]
    : platform === 'darwin' ? [{ name: t(strings, 'settings.mcp.netflix.browser.pickFilter'), extensions: ['app'] }] : [];
  const picked = await showOpenDialogForWin(getMainWindow(), {
    title: t(strings, 'settings.mcp.netflix.browser.pickTitle'),
    properties: ['openFile'],
    filters,
    ...(platform === 'darwin' ? { defaultPath: '/Applications' } : {}),
  });
  const file = picked.canceled ? '' : picked.filePaths[0] ?? '';
  if (!file) return { ok: false, reason: 'cancelled' };
  const browser = await customBrowser(file, defaultDetectDeps());
  const product = browser ? await probeBrowser(browser.exe) : null;
  if (!browser || !product) {
    sendLog(`🚫 [Netflix] Not a Chromium browser Yobi can use: ${file}`);
    return { ok: false, reason: 'notChromium' };
  }
  sendLog(`🧭 [Netflix] Picked ${product} at ${file}`);
  const value = await choiceForPickedFile(file, browser.exe);
  rememberPickedBrowser(value);
  return { ok: true, value };
}
