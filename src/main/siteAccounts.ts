import { session } from 'electron';
import { createHash } from 'node:crypto';
import { IPC, SITE_ACCOUNTS, SITE_ACCOUNT_LABELS } from '../shared/types';
import { SITE_CONNECTOR_ROWS } from '../shared/siteConnectors';
import { netflixAccountStatus, signOutNetflix } from './netflix/netflixBrowser';
import { openNetflixSignIn } from './netflix/netflixSignIn';
import type { SiteAccount, SiteAccountStatus } from '../shared/types';
import { isExpiredCookie, sendLog, sendToRenderer, sendWebNotification } from './helpers';
import { getLangCache, t } from './i18n';
import { openSignInWindow } from './signInWindow';
import { prepareSiteWindow } from './siteWindowIdentity';

interface SiteSpec {
  partition: string;
  loginUrl: string;
  cookieUrl: string;
  /** The cookie that exists only while signed in — or, with `signedInProbe`, the one whose value changes at sign-in. */
  sessionCookie: string;
  /** An address answering 401 to a visitor: asked when the session cookie alone cannot tell (`SiteConnectorRow.signedInProbe`). */
  signedInProbe?: string;
}

/*
 * X is hand-wired; every other sign-in site is a row of the connector table. A row signed in to in
 * the user's own browser (Netflix) has no partition here: `netflixBrowser.ts` owns its status.
 */
const SITES: Partial<Record<SiteAccount, SiteSpec>> = {
  x: {
    partition: 'persist:x',
    loginUrl: 'https://x.com/i/flow/login',
    cookieUrl: 'https://x.com/',
    sessionCookie: 'auth_token',
  },
  ...Object.fromEntries(SITE_CONNECTOR_ROWS.flatMap((row) => ('partition' in row
    ? [[row.site, { partition: row.partition, loginUrl: row.loginUrl, cookieUrl: row.cookieUrl, sessionCookie: row.sessionCookie }]]
    : []))),
};

function isBrowserSite(site: SiteAccount): boolean {
  return SITE_CONNECTOR_ROWS.some((row) => row.site === site && 'signIn' in row);
}

function specOf(site: SiteAccount): SiteSpec {
  const spec = SITES[site];
  if (!spec) throw new Error(`${site} is signed in to in the user's browser, not in a Yobi session`);
  return spec;
}

/** For factory reset and session setup; one partition per site, never shared with the AI worker. */
export const SITE_PARTITIONS: readonly string[] = SITE_ACCOUNTS.flatMap((site) => SITES[site]?.partition ?? []);

export function siteSession(site: SiteAccount): Electron.Session {
  return session.fromPartition(specOf(site).partition);
}

export async function getSiteAccountStatus(site: SiteAccount): Promise<boolean> {
  if (isBrowserSite(site)) return netflixAccountStatus().loggedIn;
  const { cookieUrl, sessionCookie, signedInProbe } = specOf(site);
  const cookies = await siteSession(site).cookies.get({ url: cookieUrl, name: sessionCookie });
  const held = cookies.find((cookie) => Boolean(cookie.value) && !isExpiredCookie(cookie.expirationDate));
  if (!held || !signedInProbe) return held !== undefined;
  return probeSignedIn(site, signedInProbe, held.value);
}

/** What the probe said for the session a site last held, by a digest of its cookie: the site is asked once per session, not per poll. */
const probed = new Map<SiteAccount, { session: string; signedIn: boolean }>();

/**
 * Whether the session is an account's, by the site's own answer: 401 = a visitor, 200 or 404 = an
 * account. Any other answer (the network down, the site failing) settles nothing: the last answer
 * for this session stands, and a session never asked about counts as signed out.
 */
async function probeSignedIn(site: SiteAccount, url: string, cookieValue: string): Promise<boolean> {
  const session = createHash('sha256').update(cookieValue).digest('hex');
  const last = probed.get(site);
  if (last?.session === session) return last.signedIn;
  let status: number;
  try {
    status = (await siteSession(site).fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) })).status;
  } catch {
    return false;
  }
  if (status !== 401 && status !== 200 && status !== 404) return false;
  const signedIn = status !== 401;
  probed.set(site, { session, signedIn });
  return signedIn;
}

const PROBE_TIMEOUT_MS = 10_000;

export async function getAllSiteAccountStatuses(): Promise<SiteAccountStatus[]> {
  return Promise.all(SITE_ACCOUNTS.map(async (site) => (isBrowserSite(site)
    ? netflixAccountStatus()
    : { site, loggedIn: await getSiteAccountStatus(site) })));
}

/*
 * The sign-in window, and any hidden window Yobi reads the signed-in site in (an Instagram
 * profile), get the Chrome identity first; it lives in `siteWindowIdentity.ts`.
 */
export { prepareSiteWindow };

function broadcast(site: SiteAccount, loggedIn: boolean): void {
  const status: SiteAccountStatus = { site, loggedIn };
  sendToRenderer(IPC.SITE_ACCOUNT_STATUS_CHANGED, status);
}

export async function openSiteAccountLogin(site: SiteAccount): Promise<boolean> {
  if (isBrowserSite(site)) return openNetflixSignIn('signIn');
  const label = SITE_ACCOUNT_LABELS[site];
  const strings = getLangCache();
  const spec = specOf(site);
  return openSignInWindow({
    id: `site:${site}`,
    label,
    title: t(strings, 'settings.accounts.loginWindow.title', { provider: label }),
    partition: spec.partition,
    url: spec.loginUrl,
    prepare: (contents) => prepareSiteWindow(contents, label),
    afterLoad: async () => {
      sendLog(t(strings, 'settings.accounts.login.opened', { provider: label }));
    },
    isSignedIn: () => getSiteAccountStatus(site),
    onSignedIn: () => {
      broadcast(site, true);
      sendWebNotification(t(strings, 'notify.signedIn.title'), label, 'success');
    },
    onClosed: (loggedIn) => broadcast(site, loggedIn),
  });
}

/** Signs out by wiping the site's own partition — it holds nothing else. */
export async function logoutSiteAccount(site: SiteAccount): Promise<boolean> {
  const label = SITE_ACCOUNT_LABELS[site];
  if (isBrowserSite(site)) {
    const wiped = await signOutNetflix();
    sendLog(wiped ? `🧹 Signed out of ${label}` : `⚠️ Signed out of ${label}, but its browser profile folder could not be deleted`);
    return true;
  }
  try {
    const ses = siteSession(site);
    await ses.clearStorageData();
    await ses.clearCache();
    broadcast(site, false);
    sendLog(`🧹 Signed out of ${label}`);
    return true;
  } catch (err: unknown) {
    sendLog(`⚠️ Sign-out failed for ${label}: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}
