import { BrowserWindow } from 'electron';
import { SILENT_WEB_PREFERENCES, muteWindow, hideBeforeMapping, parkWindowOffscreen } from './silentWindow';
import { prepareSiteWindow, siteSession } from './siteAccounts';
import { within } from './promiseRace';
import { scriptJson, type ScriptJsonOptions } from './flow/skills/jsonPick';
import type { SiteAccount } from '../shared/types';

const SETUP_TIMEOUT_MS = 10_000;
const SETTLE_MS = 1_200;
const POLL_MS = 250;
const SCROLL_WAIT_MS = 6_000;
const STALLED_SCROLLS = 2;

export interface CapturedPage {
  status: number;
  html: string;
  answers: unknown[];
  operations: string[];
  landed?: string;
}

export interface ScrollPlan {
  progress: (answers: readonly unknown[]) => number;
  target: number;
  maxScrolls: number;
  panes?: boolean;
}

const SCROLL_PAGE = 'window.scrollTo(0, document.documentElement.scrollHeight); 0';
const SCROLL_PANES = `${SCROLL_PAGE.slice(0, -2)};
for (const el of document.querySelectorAll('div')) {
  const overflow = getComputedStyle(el).overflowY;
  if ((overflow === 'auto' || overflow === 'scroll') && el.scrollHeight > el.clientHeight + 50) el.scrollTop = el.scrollHeight;
}
0`;

export interface CaptureRequest {
  site: SiteAccount;
  label: string;
  url: string;
  dataUrl: RegExp;
  pageJson: ScriptJsonOptions;
  ready: (answers: readonly unknown[]) => boolean;
  loadTimeoutMs: number;
  scroll?: ScrollPlan;
  signal?: AbortSignal;
}

function operationName(url: string, headers: Record<string, string>, postData: string | undefined): string {
  const friendly = headers['X-FB-Friendly-Name'] ?? headers['x-fb-friendly-name']
    ?? /(?:^|&)fb_api_req_friendly_name=([^&]+)/.exec(postData ?? '')?.[1];
  if (friendly) return decodeURIComponent(friendly);
  return new URL(url).pathname.replace(/\/\d{5,}\//g, '/<id>/');
}

export function parseAnswers(body: string): unknown[] {
  const text = body.replace(/^for \(;;\);/, '');
  try {
    return [JSON.parse(text) as unknown];
  } catch {
    const out: unknown[] = [];
    for (const line of text.split('\n')) {
      if (!line.trim().startsWith('{')) continue;
      try {
        out.push(JSON.parse(line) as unknown);
      } catch {
      }
    }
    return out;
  }
}

function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms)).then(() => signal?.throwIfAborted());
}

export async function captureSignedInPage(request: CaptureRequest): Promise<CapturedPage> {
  const { site, label, url, dataUrl, pageJson, ready, loadTimeoutMs, scroll, signal } = request;
  signal?.throwIfAborted();
  const win = new BrowserWindow({
    width: 1_280,
    height: 900,
    show: false,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    hiddenInMissionControl: process.platform === 'darwin',
    webPreferences: {
      session: siteSession(site),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      disableDialogs: true,
      ...SILENT_WEB_PREFERENCES,
    },
  });
  muteWindow(win);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const dbg = win.webContents.debugger;
  const pageAnswers: unknown[] = [];
  const answers: unknown[] = [];
  const operations: string[] = [];
  const pending = new Map<string, { kind: 'document' | 'data'; status: number }>();
  const names = new Map<string, string>();
  let html = '';
  let status = 0;
  let documentSeen = false;
  let changed = false;
  const all = (): unknown[] => [...pageAnswers, ...answers];

  try {
    hideBeforeMapping(win);
    win.showInactive();
    parkWindowOffscreen(win);
    await within(win.loadURL('about:blank'), SETUP_TIMEOUT_MS, `Opening the hidden ${label} window`);
    await prepareSiteWindow(win.webContents, label);
    if (!dbg.isAttached()) dbg.attach('1.3');
    dbg.on('message', (_event, method: string, params: Record<string, unknown>) => {
      if (method === 'Network.requestWillBeSent') {
        const req = params.request as { url: string; headers?: Record<string, string>; postData?: string };
        if (dataUrl.test(req.url)) names.set(params.requestId as string, operationName(req.url, req.headers ?? {}, req.postData));
        return;
      }
      if (method === 'Network.responseReceived') {
        const response = params.response as { url: string; status: number };
        const requestId = params.requestId as string;
        if (params.type === 'Document' && !documentSeen) {
          documentSeen = true;
          pending.set(requestId, { kind: 'document', status: response.status });
        } else if (dataUrl.test(response.url)) {
          operations.push(`${names.get(requestId) ?? new URL(response.url).pathname}:${response.status}`);
          pending.set(requestId, { kind: 'data', status: response.status });
        }
        return;
      }
      if (method !== 'Network.loadingFinished') return;
      const requestId = params.requestId as string;
      const entry = pending.get(requestId);
      if (!entry) return;
      pending.delete(requestId);
      void dbg.sendCommand('Network.getResponseBody', { requestId }).then((res: { body: string; base64Encoded: boolean }) => {
        const body = res.base64Encoded ? Buffer.from(res.body, 'base64').toString('utf8') : res.body;
        if (entry.kind === 'document') {
          status = entry.status;
          html = body;
          pageAnswers.push(...scriptJson(body, pageJson));
        } else {
          answers.push(...parseAnswers(body));
        }
        changed = true;
      }).catch(() => {});
    });
    await within(dbg.sendCommand('Network.enable'), SETUP_TIMEOUT_MS, `Watching the hidden ${label} window`);
    signal?.throwIfAborted();
    void win.loadURL(url).catch(() => {});

    const started = Date.now();
    let readyAt = 0;
    while (Date.now() - started < loadTimeoutMs) {
      await pause(POLL_MS, signal);
      if (win.isDestroyed()) break;
      if (!readyAt && html && changed) {
        changed = false;
        if (ready(all())) readyAt = Date.now();
      }
      if (readyAt && Date.now() - readyAt >= SETTLE_MS) break;
    }

    if (scroll && readyAt && !win.isDestroyed()) {
      let stalled = 0;
      let had = scroll.progress(all());
      for (let i = 0; i < scroll.maxScrolls && had < scroll.target && stalled < STALLED_SCROLLS; i++) {
        if (Date.now() - started >= loadTimeoutMs || win.isDestroyed()) break;
        await win.webContents.executeJavaScript(scroll.panes ? SCROLL_PANES : SCROLL_PAGE, true).catch(() => 0);
        const answered = answers.length;
        const waitStarted = Date.now();
        while (answers.length === answered && Date.now() - waitStarted < SCROLL_WAIT_MS) await pause(POLL_MS, signal);
        await pause(800 + Math.floor(Math.random() * 1_200), signal);
        const now = scroll.progress(all());
        stalled = now > had ? 0 : stalled + 1;
        had = now;
      }
    }
    const landed = win.isDestroyed() ? '' : win.webContents.getURL();
    if (landed && landed !== url) operations.unshift(`landed on ${landed}`);
    return { status, html, answers: all(), operations, ...(landed && landed !== url ? { landed } : {}) };
  } finally {
    try {
      if (dbg.isAttached()) dbg.detach();
    } catch {
    }
    if (!win.isDestroyed()) win.destroy();
  }
}
