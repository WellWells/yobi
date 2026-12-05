import { BrowserWindow } from 'electron';
import { SILENT_WEB_PREFERENCES, muteWindow, hideBeforeMapping, parkWindowOffscreen } from '../silentWindow';
import { prepareSiteWindow, siteSession } from '../siteAccounts';
import { Semaphore } from '../flow/lanes';
import { within } from '../promiseRace';
import { scriptJson } from '../flow/skills/jsonPick';
import { storyReelsIn } from '../flow/skills/instagramPosts';

const LOAD_TIMEOUT_MS = 30_000;
const SETUP_TIMEOUT_MS = 10_000;
const SETTLE_MS = 1_200;
const POLL_MS = 250;

const DATA_URL = /^https:\/\/www\.instagram\.com\/(?:graphql\/query|api\/graphql|api\/v1\/)/;
export const TIMELINE_KEY = 'xdt_api__v1__feed__user_timeline_graphql_connection';

const gate = new Semaphore(1);

export interface CapturedPage {
  status: number;
  html: string;
  answers: unknown[];
  operations: string[];
  landed?: string;
}

function operationName(url: string, headers: Record<string, string>, postData: string | undefined): string {
  const friendly = headers['X-FB-Friendly-Name'] ?? headers['x-fb-friendly-name']
    ?? /(?:^|&)fb_api_req_friendly_name=([^&]+)/.exec(postData ?? '')?.[1];
  if (friendly) return decodeURIComponent(friendly);
  return new URL(url).pathname.replace(/\/\d{5,}\//g, '/<id>/');
}

function parseAnswers(body: string): unknown[] {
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

export function readSignedInPage(url: string, ready: (answers: readonly unknown[]) => boolean, signal?: AbortSignal): Promise<CapturedPage> {
  return gate.runExclusive(() => capture(url, ready, signal));
}

function hasTimeline(answers: readonly unknown[]): boolean {
  return answers.some((a) => JSON.stringify(a).includes(TIMELINE_KEY));
}

export function readSignedInProfile(author: string, signal?: AbortSignal): Promise<CapturedPage> {
  return readSignedInPage(`https://www.instagram.com/${author}/`, hasTimeline, signal);
}

export function readSignedInStories(url: string, signal?: AbortSignal): Promise<CapturedPage> {
  return readSignedInPage(url, (answers) => storyReelsIn(answers) !== null || hasTimeline(answers), signal);
}

async function capture(url: string, ready: (answers: readonly unknown[]) => boolean, signal: AbortSignal | undefined): Promise<CapturedPage> {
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
      session: siteSession('instagram'),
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

  try {
    hideBeforeMapping(win);
    win.showInactive();
    parkWindowOffscreen(win);
    await within(win.loadURL('about:blank'), SETUP_TIMEOUT_MS, 'Opening the hidden Instagram window');
    await prepareSiteWindow(win.webContents, 'Instagram');
    if (!dbg.isAttached()) dbg.attach('1.3');
    dbg.on('message', (_event, method: string, params: Record<string, unknown>) => {
      if (method === 'Network.requestWillBeSent') {
        const request = params.request as { url: string; headers?: Record<string, string>; postData?: string };
        if (DATA_URL.test(request.url)) names.set(params.requestId as string, operationName(request.url, request.headers ?? {}, request.postData));
        return;
      }
      if (method === 'Network.responseReceived') {
        const response = params.response as { url: string; status: number };
        const requestId = params.requestId as string;
        if (params.type === 'Document' && !documentSeen) {
          documentSeen = true;
          pending.set(requestId, { kind: 'document', status: response.status });
        } else if (DATA_URL.test(response.url)) {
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
          pageAnswers.push(...scriptJson(body, { sjsOnly: true }));
        } else {
          answers.push(...parseAnswers(body));
        }
        changed = true;
      }).catch(() => {});
    });
    await within(dbg.sendCommand('Network.enable'), SETUP_TIMEOUT_MS, 'Watching the hidden Instagram window');
    signal?.throwIfAborted();
    void win.loadURL(url).catch(() => {});

    const started = Date.now();
    let readyAt = 0;
    while (Date.now() - started < LOAD_TIMEOUT_MS) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      signal?.throwIfAborted();
      if (win.isDestroyed()) break;
      if (!readyAt && html && changed) {
        changed = false;
        if (ready([...pageAnswers, ...answers])) readyAt = Date.now();
      }
      if (readyAt && Date.now() - readyAt >= SETTLE_MS) break;
    }
    const landed = win.isDestroyed() ? '' : win.webContents.getURL();
    if (landed && landed !== url) operations.unshift(`landed on ${landed}`);
    return { status, html, answers: [...pageAnswers, ...answers], operations, ...(landed && landed !== url ? { landed } : {}) };
  } finally {
    try {
      if (dbg.isAttached()) dbg.detach();
    } catch {
    }
    if (!win.isDestroyed()) win.destroy();
  }
}
