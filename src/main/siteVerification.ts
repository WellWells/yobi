import { BrowserWindow } from 'electron';
import type { WebContents } from 'electron';
import { FlowUserError } from './flow/userError';
import { sendActionNeededNotification, sendLog, setSiteVerificationOpener } from './helpers';
import { getLangCache, t } from './i18n';
import { openSignInWindow } from './signInWindow';
import { prepareSiteWindow } from './siteAccounts';
import { raceAbort } from './promiseRace';
import { siteLabel } from '../shared/linkSites/rows';

export const SITE_VERIFICATION_TIMEOUT_MS = 120_000;
export const SITE_VERIFICATION_NOTICE_COOLDOWN_MS = 10 * 60_000;

export interface SiteVerificationRequest {
  site: string;
  partition: string;
  url: string;
  isCleared(contents: WebContents): Promise<boolean>;
  signal?: AbortSignal;
}

export class SiteVerificationRequired extends FlowUserError {
  constructor(readonly site: string) {
    const label = siteLabel(site);
    super('flow.error.siteVerificationNeeded', { site: label }, siteVerificationNeededMessage(label));
    this.name = 'SiteVerificationRequired';
  }
}

export function siteVerificationNeededMessage(label: string): string {
  return `${label} needs a one-time verification in Yobi on this computer`;
}

function notCompleted(label: string, why: string): FlowUserError {
  return new FlowUserError('flow.error.siteVerificationIncomplete', { site: label }, `${label} verification was not completed (${why})`);
}

const inFlight = new Map<string, Promise<void>>();
const offered = new Map<string, Omit<SiteVerificationRequest, 'signal'>>();
const noticedAt = new Map<string, number>();

function openWindow({ site, partition, url, isCleared }: Omit<SiteVerificationRequest, 'signal'>): Promise<void> {
  const label = siteLabel(site);
  return new Promise<void>((resolve, reject) => {
    let contents: WebContents | null = null;
    let settled = false;
    const finish = (err?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve();
    };
    const close = (): void => {
      if (contents && !contents.isDestroyed()) BrowserWindow.fromWebContents(contents)?.close();
    };
    const timer = setTimeout(() => {
      finish(notCompleted(label, `nothing within ${SITE_VERIFICATION_TIMEOUT_MS / 1_000} s`));
      close();
    }, SITE_VERIFICATION_TIMEOUT_MS);
    const cleared = async (): Promise<boolean> => {
      if (!contents || contents.isDestroyed()) return false;
      return isCleared(contents).catch(() => false);
    };
    sendLog(`🧩 [${label}] The page wants a person: opening its verification window`);
    openSignInWindow({
      id: `verify-${site}`,
      label,
      title: t(getLangCache(), 'siteVerify.title', { site: label }),
      partition,
      url,
      prepare: async (wc) => {
        contents = wc;
        await prepareSiteWindow(wc, label);
      },
      isSignedIn: cleared,
      onSignedIn: () => {
        sendLog(`🧩 [${label}] Verification passed`);
        finish();
      },
      onClosed: (passed) => finish(passed ? undefined : notCompleted(label, 'the window was closed')),
    }).then(
      (opened) => {
        if (!opened) finish(notCompleted(label, 'another sign-in window is open'));
      },
      (err: unknown) => finish(notCompleted(label, err instanceof Error ? err.message : String(err))),
    );
  });
}

export function requestSiteVerification(request: SiteVerificationRequest): Promise<void> {
  const { signal, ...spec } = request;
  let shared = inFlight.get(spec.site);
  if (!shared) {
    shared = openWindow(spec).finally(() => inFlight.delete(spec.site));
    inFlight.set(spec.site, shared);
  }
  return raceAbort(shared, signal);
}

export function openOfferedSiteVerification(site: string): void {
  const spec = offered.get(site);
  if (!spec) {
    sendLog(`🧩 No verification on offer for "${site}"`);
    return;
  }
  requestSiteVerification(spec).then(
    () => offered.delete(site),
    (err: unknown) => sendLog(`🧩 [${siteLabel(site)}] ${err instanceof Error ? err.message : String(err)}`),
  );
}

export function offerSiteVerification(request: Omit<SiteVerificationRequest, 'signal'>): SiteVerificationRequired {
  const { site } = request;
  offered.set(site, request);
  setSiteVerificationOpener(openOfferedSiteVerification);
  const now = Date.now();
  const last = noticedAt.get(site) ?? 0;
  if (now - last >= SITE_VERIFICATION_NOTICE_COOLDOWN_MS) {
    noticedAt.set(site, now);
    const strings = getLangCache();
    const label = siteLabel(site);
    sendActionNeededNotification(
      t(strings, 'siteVerify.notify.title', { site: label }),
      t(strings, 'siteVerify.notify.body', { site: label }),
      'warning',
      { id: 'open-site-verification', label: t(strings, 'siteVerify.notify.action'), site },
    );
  }
  sendLog(`🧩 [${siteLabel(site)}] The page wants a person, and nobody at the computer started this read`);
  return new SiteVerificationRequired(site);
}
