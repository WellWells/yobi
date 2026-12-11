import { BrowserWindow, session } from 'electron';
import { Semaphore } from './flow/lanes';
import { isBlockedHost } from './requestBlocklist';
import { SILENT_WEB_PREFERENCES, muteWindow, hideBeforeMapping, parkWindowOffscreen } from './silentWindow';
import { recordResponses, type RecordedResponse } from './sitePageRecorder';
import { prepareSiteWindow } from './siteWindowIdentity';
import { userAgentForUrl } from './userAgent';
import { siteLabel } from '../shared/linkSites/rows';
import { bySite } from '../shared/siteConnectors';

export interface SitePageRequest {
  url: string;
  resourceType: string;
}

interface SitePageSpec {
  reader: string;
  account?: string;
  blocks(request: SitePageRequest): boolean;
  chromeIdentity?: boolean;
  records?(url: string): boolean;
  whileLoading?: boolean;
}

export function isBilibiliMediaRequest(url: string): boolean {
  return /\.m4s(?:[?#]|$)|bilivideo\.|\/\/upos-|akamaized\./i.test(url);
}

export function isVimeoMediaRequest(url: string): boolean {
  return /^https?:\/\/(?:vod-[\w-]+|skyfire)\.vimeocdn\.com\//i.test(url);
}

export function isRedditMediaRequest(url: string): boolean {
  return /\/\/(?:v|packaged-media)\.redd\.it\//i.test(url);
}

const HEAVY_RESOURCES = new Set(['image', 'media', 'font']);

export function isDcardHeavyRequest({ url, resourceType }: SitePageRequest): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'challenges.cloudflare.com' || parsed.pathname.startsWith('/cdn-cgi/')) return false;
  return HEAVY_RESOURCES.has(resourceType) || (resourceType !== 'mainFrame' && isBlockedHost(host));
}

export function isZhihuHeavyRequest(request: SitePageRequest): boolean {
  return !/^https:\/\/static\.zhihu\.com\//i.test(request.url) && isDcardHeavyRequest(request);
}

export function isZhihuCommentList(url: string): boolean {
  return /^https:\/\/www\.zhihu\.com\/api\/v4\/comment_v5\/\w+\/\d+\/root_comment\?/i.test(url);
}

export function isTumblrHeavyRequest(request: SitePageRequest): boolean {
  if (isDcardHeavyRequest(request) || /^https:\/\/[^/]+\/__challenge\//i.test(request.url)) return true;
  return request.resourceType !== 'mainFrame' && !/^https:\/\/(?:[\w-]+\.)*tumblr\.com\//i.test(request.url);
}

export function isTumblrReplyList(url: string): boolean {
  return /^https:\/\/www\.tumblr\.com\/api\/v2\/blog\/[^/?]+\/post\/\d+\/replies\?/i.test(url);
}

const SIGN_IN_PARTITIONS = bySite((row) => ('partition' in row ? row.partition : ''));

const SITE_PAGES = {
  bilibili: {
    reader: 'persist:bilibili-reader',
    account: SIGN_IN_PARTITIONS.bilibili,
    blocks: ({ url }: SitePageRequest) => isBilibiliMediaRequest(url),
  },
  dcard: { reader: 'persist:dcard-reader', blocks: isDcardHeavyRequest, chromeIdentity: true },
  reddit: { reader: 'persist:reddit-reader', blocks: ({ url }: SitePageRequest) => isRedditMediaRequest(url), chromeIdentity: true },
  vimeo: { reader: 'vimeo-reader', blocks: ({ url }: SitePageRequest) => isVimeoMediaRequest(url), chromeIdentity: true },
  agoda: { reader: 'agoda-reader', blocks: isDcardHeavyRequest, chromeIdentity: true, whileLoading: true },
  zhihu: {
    reader: 'persist:zhihu-reader',
    account: SIGN_IN_PARTITIONS.zhihu,
    blocks: isZhihuHeavyRequest,
    chromeIdentity: true,
    records: isZhihuCommentList,
    whileLoading: true,
  },
  tumblr: { reader: 'tumblr-reader', blocks: isTumblrHeavyRequest, chromeIdentity: true, records: isTumblrReplyList },
} as const satisfies Record<string, SitePageSpec>;

export type SitePageSite = keyof typeof SITE_PAGES;

export const READER_PARTITIONS: readonly string[] = Object.values(SITE_PAGES).map((spec) => spec.reader);

export function sitePagePartition(site: SitePageSite): string {
  return SITE_PAGES[site].reader;
}

export const SITE_PAGE_TIMEOUT_MS = 50_000;
export const SITE_PAGE_READ_MS = 60_000;
const POLL_MS = 200;
const FRAME_SCRIPT_MS = 15_000;

const gates = new Map<string, Semaphore>();
const readers = new Set<number>();
const filtered = new Set<string>();

function gateFor(partition: string): Semaphore {
  let gate = gates.get(partition);
  if (!gate) {
    gate = new Semaphore(1);
    gates.set(partition, gate);
  }
  return gate;
}

function installMediaFilter(site: SitePageSite, partition: string, ses: Electron.Session): void {
  if (filtered.has(partition)) return;
  filtered.add(partition);
  const spec: SitePageSpec = SITE_PAGES[site];
  ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
    const reader = details.webContentsId !== undefined && readers.has(details.webContentsId);
    callback({ cancel: reader && spec.blocks({ url: details.url, resourceType: details.resourceType ?? '' }) });
  });
}

function stopped(signal: AbortSignal): unknown {
  return signal.reason ?? new Error('Site page read stopped');
}

export class SitePageTimeout extends Error {
  constructor(readonly site: string, ms: number) {
    super(`The ${site} page did not answer within ${ms / 1_000} s`);
    this.name = 'SitePageTimeout';
  }
}

export interface SitePage {
  evaluate(code: string): Promise<unknown>;
  waitFor(code: string, ms?: number): Promise<unknown>;
}

export function withSitePage<T>(
  site: SitePageSite,
  url: string,
  signal: AbortSignal | undefined,
  read: (page: SitePage, recorded: readonly RecordedResponse[]) => Promise<T>,
): Promise<T> {
  const { reader } = SITE_PAGES[site];
  return holdingPartition(reader, signal, () => openAndRead(site, reader, url, signal, read));
}

export function withAccountPage<T>(
  site: SitePageSite,
  url: string,
  signal: AbortSignal | undefined,
  read: (page: SitePage, recorded: readonly RecordedResponse[]) => Promise<T>,
): Promise<T> {
  const { account }: SitePageSpec = SITE_PAGES[site];
  if (!account) return Promise.reject(new Error(`${site} has no sign-in to read a page with`));
  return holdingPartition(account, signal, () => openAndRead(site, account, url, signal, read));
}

export function renewSitePageCookie(
  site: SitePageSite,
  url: string,
  name: string,
  signal: AbortSignal | undefined,
  read: (page: SitePage) => Promise<unknown>,
): Promise<boolean> {
  const { reader } = SITE_PAGES[site];
  return holdingPartition(reader, signal, async () => {
    const { cookies } = session.fromPartition(reader);
    await cookies.remove(url, name);
    await openAndRead(site, reader, url, signal, read);
    return (await cookies.get({ url, name })).length > 0;
  });
}

async function holdingPartition<T>(partition: string, signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> {
  const gate = gateFor(partition);
  try {
    await gate.acquire(signal);
  } catch (err) {
    if (signal?.aborted) throw stopped(signal);
    throw err;
  }
  try {
    signal?.throwIfAborted();
    return await work();
  } finally {
    gate.release();
  }
}

async function openAndRead<T>(
  site: SitePageSite,
  partition: string,
  url: string,
  signal: AbortSignal | undefined,
  read: (page: SitePage, recorded: readonly RecordedResponse[]) => Promise<T>,
): Promise<T> {
  const ses = session.fromPartition(partition);
  installMediaFilter(site, partition, ses);
  const win = new BrowserWindow({
    width: 1_280,
    height: 900,
    show: false,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    hiddenInMissionControl: process.platform === 'darwin',
    webPreferences: {
      session: ses,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      disableDialogs: true,
      ...SILENT_WEB_PREFERENCES,
    },
  });
  const contentsId = win.webContents.id;
  readers.add(contentsId);
  muteWindow(win);
  win.webContents.setUserAgent(userAgentForUrl(url));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  let loadError = '';
  win.webContents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
    if (isMainFrame && code !== -3) loadError = `${description} (${code})`;
  });
  let end = (_reason: unknown): void => {};
  const ended = new Promise<never>((_resolve, reject) => {
    end = reject;
  });
  ended.catch(() => {});
  const onAbort = (): void => end(stopped(signal as AbortSignal));
  signal?.addEventListener('abort', onAbort, { once: true });
  const deadline = setTimeout(() => end(new SitePageTimeout(site, SITE_PAGE_READ_MS)), SITE_PAGE_READ_MS);

  const whileLoading = (SITE_PAGES[site] as SitePageSpec).whileLoading === true;
  const lostFrames = new Set<(err: Error) => void>();
  win.webContents.on('did-navigate', () => {
    for (const lose of lostFrames) lose(new Error(`The ${site} page moved on before the script answered`));
    lostFrames.clear();
  });
  const inMainFrame = (code: string): Promise<unknown> => new Promise((resolve, reject) => {
    const lose = (err: Error): void => {
      clearTimeout(cap);
      lostFrames.delete(lose);
      reject(err);
    };
    const cap = setTimeout(() => lose(new Error(`The ${site} page's script did not answer within ${FRAME_SCRIPT_MS / 1_000} s`)), FRAME_SCRIPT_MS);
    lostFrames.add(lose);
    win.webContents.mainFrame.executeJavaScript(code, true).then(
      (value) => { clearTimeout(cap); lostFrames.delete(lose); resolve(value); },
      (err: unknown) => lose(err instanceof Error ? err : new Error(String(err))),
    );
  });
  const evaluate = async (code: string): Promise<unknown> => {
    signal?.throwIfAborted();
    if (win.isDestroyed()) throw new Error(`The ${site} page closed`);
    const run = whileLoading ? inMainFrame(code) : win.webContents.executeJavaScript(code, true);
    return Promise.race([run, ended]);
  };
  const waitFor = async (code: string, ms = SITE_PAGE_TIMEOUT_MS): Promise<unknown> => {
    const started = Date.now();
    while (Date.now() - started < ms) {
      signal?.throwIfAborted();
      if (loadError) throw new Error(`The ${site} page did not load: ${loadError}`);
      const value = await evaluate(code).catch((err: unknown) => {
        if (signal?.aborted || win.isDestroyed() || err instanceof SitePageTimeout) throw err;
        return null;
      });
      if (value !== null && value !== undefined) return value;
      await Promise.race([new Promise((resolve) => setTimeout(resolve, POLL_MS)), ended]);
    }
    signal?.throwIfAborted();
    throw new SitePageTimeout(site, ms);
  };

  try {
    hideBeforeMapping(win);
    const identity = (SITE_PAGES[site] as SitePageSpec).chromeIdentity === true;
    if (identity) await Promise.race([win.loadURL('about:blank'), ended]);
    win.showInactive();
    parkWindowOffscreen(win);
    if (identity) await Promise.race([prepareSiteWindow(win.webContents, siteLabel(site)), ended]);
    const { records }: SitePageSpec = SITE_PAGES[site];
    const recorded = records ? await Promise.race([recordResponses(win.webContents, records), ended]) : [];
    void win.loadURL(url).catch(() => {});
    return await Promise.race([read({ evaluate, waitFor }, recorded), ended]);
  } catch (err) {
    if (signal?.aborted) throw stopped(signal);
    throw err;
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener('abort', onAbort);
    if (!win.isDestroyed()) win.destroy();
    readers.delete(contentsId);
  }
}
