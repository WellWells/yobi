import { BrowserWindow, session, type Session } from 'electron';
import { CLEAN_UA } from '../../userAgent';
import { SILENT_WEB_PREFERENCES, muteWindow, hideBeforeMapping, parkWindowOffscreen } from '../../silentWindow';
import { siteSession } from '../../siteAccounts';
import { X_READER_PARTITION } from '../../xReaderPartition';
import { isDcardHeavyRequest } from '../../sitePage';
import { Semaphore } from '../lanes';
import { stopSignal } from '../stopSignal';
import { within } from '../../promiseRace';
import { readGraphqlResponse, readSsrGraphql, type XGraphqlResult } from './xSsr';

const LOAD_TIMEOUT_MS = 25_000;
const SETUP_TIMEOUT_MS = 10_000;
const SETTLE_MS = 1_500;
const POLL_MS = 250;
const QUIET_MS = 8_000;

const GRAPHQL_RE = /\/i\/api\/graphql\/[^/]+\/(?:UserOriginalsTimeline|UserTweets|TweetDetail|SearchTimeline)(?:\?|$)/;

const VISITOR_GRAPHQL_RE = /^https:\/\/(?:api\.x\.com|x\.com\/i\/api)\/graphql\/[^/]+\/(?:UserOriginalsTimeline|UserTweets|TweetDetail|TweetResultByRestId|ArticleByTweetId|UserByScreenName)(?:\?|$)/;

const signedInGate = new Semaphore(1);
const visitorGate = new Semaphore(2);

export interface XCapturedPage {
  status: number;
  results: XGraphqlResult[];
  operations: string[];
}

const ANY_GRAPHQL_RE = /\/graphql\/[^/]+\/([A-Za-z]+)/;

interface Pending {
  url: string;
  kind: 'document' | 'graphql';
  status: number;
  postData?: string;
}

export async function readSignedInXPage(
  url: string,
  ready: (results: XGraphqlResult[]) => boolean,
  keep: RegExp = GRAPHQL_RE,
  signal?: AbortSignal,
): Promise<XCapturedPage> {
  return signedInGate.runExclusive(() => capture(siteSession('x'), url, ready, keep, signal));
}

let visitors: Session | null = null;

function visitorSession(): Session {
  if (!visitors) {
    visitors = session.fromPartition(X_READER_PARTITION);
    visitors.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
      callback({ cancel: isDcardHeavyRequest({ url: details.url, resourceType: details.resourceType ?? '' }) });
    });
  }
  return visitors;
}

export async function readVisitorXPage(
  url: string,
  ready: (results: XGraphqlResult[]) => boolean,
  signal?: AbortSignal,
): Promise<XCapturedPage> {
  return visitorGate.runExclusive(() => capture(visitorSession(), url, ready, VISITOR_GRAPHQL_RE, signal, QUIET_MS));
}

async function capture(
  pageSession: Session,
  url: string,
  ready: (results: XGraphqlResult[]) => boolean,
  keep: RegExp,
  given: AbortSignal | undefined,
  quietMs = Number.POSITIVE_INFINITY,
): Promise<XCapturedPage> {
  const signal = given ?? stopSignal();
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
      session: pageSession,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      disableDialogs: true,
      ...SILENT_WEB_PREFERENCES,
    },
  });
  muteWindow(win);
  win.webContents.setUserAgent(CLEAN_UA);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const pending = new Map<string, Pending>();
  const results: XGraphqlResult[] = [];
  let status = 0;
  let documentSeen = false;
  let answeredAt = Number.POSITIVE_INFINITY;
  const operations = new Set<string>();
  const dbg = win.webContents.debugger;

  try {
    hideBeforeMapping(win);
    win.showInactive();
    parkWindowOffscreen(win);
    await within(win.loadURL('about:blank'), SETUP_TIMEOUT_MS, 'Opening the hidden X window');
    dbg.attach('1.3');
    const posted = new Map<string, string>();
    dbg.on('message', (_event, method: string, params: Record<string, unknown>) => {
      if (method === 'Network.requestWillBeSent') {
        const request = params.request as { url: string; postData?: string };
        if (request.postData && keep.test(request.url)) posted.set(params.requestId as string, request.postData);
        return;
      }
      if (method === 'Network.responseReceived') {
        const response = params.response as { url: string; status: number };
        const type = params.type as string;
        const operation = ANY_GRAPHQL_RE.exec(response.url)?.[1];
        if (operation) {
          operations.add(`${operation}:${response.status}`);
          answeredAt = Date.now();
        }
        const requestId = params.requestId as string;
        if (type === 'Document' && !documentSeen) {
          documentSeen = true;
          pending.set(requestId, { url: response.url, kind: 'document', status: response.status });
        } else if (keep.test(response.url)) {
          pending.set(requestId, { url: response.url, kind: 'graphql', status: response.status, postData: posted.get(requestId) });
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
          results.push(...readSsrGraphql(body));
          return;
        }
        const result = readGraphqlResponse(entry.url, body, entry.postData);
        if (result) results.push(result);
      }).catch(() => {});
    });
    await within(dbg.sendCommand('Network.enable'), SETUP_TIMEOUT_MS, 'Watching the hidden X window');
    signal?.throwIfAborted();
    void win.loadURL(url).catch(() => {});

    const started = Date.now();
    let readyAt = 0;
    while (Date.now() - started < LOAD_TIMEOUT_MS) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
      signal?.throwIfAborted();
      if (win.isDestroyed()) break;
      if (!readyAt && ready(results)) readyAt = Date.now();
      if (readyAt && Date.now() - readyAt >= SETTLE_MS) break;
      if (!readyAt && Date.now() - answeredAt >= quietMs) break;
    }
    return { status, results: [...results], operations: [...operations] };
  } finally {
    try {
      if (dbg.isAttached()) dbg.detach();
    } catch {
    }
    if (!win.isDestroyed()) win.destroy();
  }
}
