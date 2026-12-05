import { BrowserWindow, net } from 'electron';
import { TextDecoder } from 'node:util';
import { userAgentForUrl } from './userAgent';
import { loadURLFollowingIdentity } from './navigationIdentity';
import { SILENT_WEB_PREFERENCES, muteWindow } from './silentWindow';
import { guardPublicOnly, markHeadless, unguardPublicOnly, unmarkHeadless } from './requestFilter';
import { appendLogLine, fileStamp } from './logFile';
import { withTimeout } from './promiseRace';
import {
  assertPublicHostLiteral, assertPublicWebUrl, followPublicRedirects, isPublicWebOnly,
  PrivateAddressRefusedError,
} from './net/publicWebScope';
import type { RawHop } from './net/publicWebScope';

const LOAD_TIMEOUT_MS = 25_000;

const LOAD_STALL_MS = 8_000;

const RAW_FETCH_TIMEOUT_MS = 15_000;

const RAW_FETCH_MAX_BYTES = 10 * 1_048_576;

const JS_SETTLE_MS = 1_500;

const THIN_SETTLE_MS = 5_000;

const SETTLE_POLL_MS = 250;

const SETTLE_STABLE_READS = 3;

const MIN_TEXT_CHARS = 400;

const TEXT_LENGTH_SCRIPT = 'document.body ? document.body.innerText.length : 0';

const JS_EXEC_TIMEOUT_MS = 10_000;

const ABORTED_LOAD = -3;
export const URL_PARSER_PARTITION = 'persist:url-parser';

export function ensureHttpScheme(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export interface RawFetchOptions {
  headers?: Record<string, string>;
  validateRedirectHost?: (host: string) => void;
  cookiesFrom?: Electron.Session;
  origin?: string;
  post?: { contentType: string; body: string };
  signal?: AbortSignal;
  cache?: Electron.ClientRequestConstructorOptions['cache'];
  keepBytes?: boolean;
  maxBytes?: number;
}

function abortReason(signal: AbortSignal, fallback = 'Raw fetch aborted'): Error {
  return signal.reason instanceof Error ? signal.reason : new Error(fallback);
}

export interface RawFetchResponse {
  status: number;
  text: string;
  finalUrl: string;
  headers?: Readonly<Record<string, string>>;
  bytes?: Buffer;
}

export async function fetchRawText(url: string, options?: RawFetchOptions): Promise<string> {
  return (await fetchRawResponse(url, options)).text;
}

export async function fetchRawResponse(url: string, options?: RawFetchOptions): Promise<RawFetchResponse> {
  const start = ensureHttpScheme(url);
  if (!isPublicWebOnly()) return responseOf(await requestRaw(start, options, false));
  const { response, finalUrl } = await followPublicRedirects(
    start,
    options?.validateRedirectHost,
    (hopUrl, method) => requestRaw(hopUrl, method === 'GET' ? { ...options, post: undefined } : options, true),
  );
  return { ...response, finalUrl };
}

function responseOf(hop: RawHop<RawFetchResponse>): RawFetchResponse {
  if ('response' in hop) return hop.response;
  throw new Error(`Unexpected redirect to ${hop.redirectTo}`);
}

function requestRaw(
  url: string,
  options: RawFetchOptions | undefined,
  stopAtRedirect: boolean,
): Promise<RawHop<RawFetchResponse>> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const guard = options?.validateRedirectHost;
    const cookiesFrom = options?.cookiesFrom;
    const post = options?.post;
    const signal = options?.signal;
    if (signal?.aborted) {
      reject(abortReason(signal));
      return;
    }
    let finalUrl = url;
    const request = net.request({
      url: finalUrl,
      method: post ? 'POST' : 'GET',
      redirect: guard || stopAtRedirect ? 'manual' : 'follow',
      ...(cookiesFrom ? { session: cookiesFrom, useSessionCookies: true } : {}),
      ...(options?.origin ? { origin: options.origin } : {}),
      ...(options?.cache ? { cache: options.cache } : {}),
    });
    for (const [name, value] of Object.entries(options?.headers ?? {})) request.setHeader(name, value);
    if (post) request.setHeader('Content-Type', post.contentType);
    const chunks: Buffer[] = [];

    const settle = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = (): void => {
      settle();
      request.abort();
      if (signal) reject(abortReason(signal));
    };

    if (stopAtRedirect) {
      request.on('redirect', (_status, method, redirectUrl) => {
        settle();
        request.abort();
        resolve({ redirectTo: redirectUrl, method });
      });
    } else if (guard) {
      request.on('redirect', (_status, _method, redirectUrl) => {
        let host = '';
        try {
          host = new URL(redirectUrl).hostname.toLowerCase();
          guard(host);
        } catch (err) {
          settle();
          request.abort();
          reject(err instanceof Error ? err : new Error(String(err)));
          return;
        }
        finalUrl = redirectUrl;
        request.followRedirect();
      });
    }

    request.on('response', (response) => {
      let received = 0;
      let overflowed = false;
      const maxBytes = options?.maxBytes ?? RAW_FETCH_MAX_BYTES;
      response.on('data', (chunk: Buffer) => {
        if (overflowed) return;
        received += chunk.length;
        if (received > maxBytes) {
          overflowed = true;
          settle();
          request.abort();
          reject(new Error(`Raw fetch body exceeded ${Math.round(maxBytes / 1_048_576)} MB`));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => {
        if (overflowed) return;
        settle();
        const body = Buffer.concat(chunks);
        resolve({
          response: {
            status: response.statusCode,
            text: decodeBody(body, headerValue(response.headers['content-type'])),
            finalUrl,
            headers: firstHeaderValues(response.headers),
            ...(options?.keepBytes ? { bytes: body } : {}),
          },
        });
      });
      response.on('error', (err: Error) => {
        settle();
        reject(err);
      });
    });

    request.on('error', (err: Error) => {
      settle();
      reject(err);
    });

    timer = setTimeout(() => {
      settle();
      request.abort();
      reject(new Error(`Raw fetch timed out after ${RAW_FETCH_TIMEOUT_MS / 1_000}s`));
    }, RAW_FETCH_TIMEOUT_MS);
    signal?.addEventListener('abort', onAbort, { once: true });

    request.end(post?.body);
  });
}

function headerValue(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? '' : value ?? '';
}

function firstHeaderValues(headers: Record<string, string | string[]>): Record<string, string> {
  return Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), headerValue(value)]));
}

function decodeBody(body: Buffer, contentType: string): string {
  const label = charsetOf(contentType) ?? sniffCharset(body) ?? 'utf-8';
  if (/^utf-?8$/i.test(label)) return body.toString('utf8');
  try {
    return new TextDecoder(label).decode(body);
  } catch {
    return body.toString('utf8');
  }
}

function charsetOf(contentType: string): string | null {
  const match = /charset=["']?([\w.:-]+)/i.exec(contentType);
  return match ? match[1] : null;
}

function sniffCharset(body: Buffer): string | null {
  const head = body.subarray(0, 2_048).toString('latin1');
  const meta = /<meta[^>]+charset=["']?([\w.:-]+)/i.exec(head);
  if (meta) return meta[1];
  const xml = /<\?xml[^>]+encoding=["']([\w.:-]+)/i.exec(head);
  return xml ? xml[1] : null;
}

export interface PageLoadResult {
  html: string;
  finalUrl: string;
  status?: number;
}

export async function loadPageHtml(
  url: string,
  validateRedirectHost?: (host: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  return (await loadPageResult(url, validateRedirectHost, signal)).html;
}

async function snapshotDom(win: BrowserWindow, status: number): Promise<PageLoadResult> {
  const html = (await withTimeout(
    win.webContents.executeJavaScript('document.documentElement.innerHTML'),
    JS_EXEC_TIMEOUT_MS,
    () => new Error(`DOM serialization timed out after ${JS_EXEC_TIMEOUT_MS / 1_000}s`),
  )) as string;
  return { html, finalUrl: win.webContents.getURL(), ...(status > 0 ? { status } : {}) };
}

export function loadPageResult(
  url: string,
  validateRedirectHost?: (host: string) => void,
  signal?: AbortSignal,
): Promise<PageLoadResult> {
  if (!isPublicWebOnly()) return openPageWindow(url, validateRedirectHost, false, signal);
  return assertPublicWebUrl(url).then(() => openPageWindow(url, validateRedirectHost, true, signal));
}

function openPageWindow(
  url: string,
  validateRedirectHost: ((host: string) => void) | undefined,
  publicOnly: boolean,
  signal: AbortSignal | undefined,
): Promise<PageLoadResult> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortReason(signal, 'Page load aborted'));
      return;
    }
    let settled = false;
    let domReady = false;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let documentStatus = 0;

    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    let stoppedLoading = false;

    const stopSettling = (): void => {
      if (settleTimer) clearTimeout(settleTimer);
      if (pollTimer) clearTimeout(pollTimer);
      if (stallTimer) clearTimeout(stallTimer);
      pollTimer = null;
      stallTimer = null;
    };

    const win = new BrowserWindow({
      x: -20_000,
      y: -20_000,
      width: 1_280,
      height: 900,
      show: false,
      skipTaskbar: true,
      focusable: false,
      webPreferences: {
        partition: URL_PARSER_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
        disableDialogs: true,
        disableBlinkFeatures: 'WebAuth',
        ...SILENT_WEB_PREFERENCES,
      },
    });

    win.webContents.setUserAgent(userAgentForUrl(url));
    muteWindow(win);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

    const contentsId = win.webContents.id;
    markHeadless(contentsId);

    const onAbort = (): void => {
      if (!signal) return;
      settled = true;
      stopSettling();
      clearTimeout(timeout);
      teardown();
      reject(abortReason(signal, 'Page load aborted'));
    };

    const teardown = (): void => {
      signal?.removeEventListener('abort', onAbort);
      unmarkHeadless(contentsId);
      unguardPublicOnly(contentsId);
      safeDestroy(win);
    };

    const fail = (err: unknown): void => {
      if (settled) return;
      settled = true;
      stopSettling();
      clearTimeout(timeout);
      teardown();
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    signal?.addEventListener('abort', onAbort, { once: true });

    const finish = async (): Promise<void> => {
      try {
        if (publicOnly) await assertPublicWebUrl(win.webContents.getURL());
        const result = await snapshotDom(win, documentStatus);
        teardown();
        resolve(result);
      } catch (err) {
        teardown();
        reject(err);
      }
    };

    if (publicOnly) {
      guardPublicOnly(contentsId, (refusedUrl) => fail(new PrivateAddressRefusedError(refusedUrl)));
    }

    if (validateRedirectHost || publicOnly) {
      const guardNavigation = (event: Electron.Event, targetUrl: string): void => {
        try {
          const host = new URL(targetUrl).hostname.toLowerCase();
          if (publicOnly) assertPublicHostLiteral(host, targetUrl);
          validateRedirectHost?.(host);
        } catch (err) {
          event.preventDefault();
          fail(err);
        }
      };
      win.webContents.on('will-redirect', guardNavigation);
      win.webContents.on('will-navigate', guardNavigation);
    }

    const stopLoading = (): void => {
      stoppedLoading = true;
      try {
        win.webContents.stop();
      } catch {
      }
    };

    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      stopSettling();
      if (domReady) {
        appendLogLine(`[${fileStamp(new Date())}] ⚠️ [Page] load never fired within ${LOAD_TIMEOUT_MS / 1_000}s, serializing the DOM as it stands: ${url}`);
        stopLoading();
        void finish();
        return;
      }
      teardown();
      reject(new Error(`Page load timed out after ${LOAD_TIMEOUT_MS / 1_000}s`));
    }, LOAD_TIMEOUT_MS);

    win.webContents.on('dom-ready', () => {
      domReady = true;
      if (settled || settleTimer) return;
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        stallTimer = null;
        if (settled || settleTimer) return;
        appendLogLine(`[${fileStamp(new Date())}] ⚠️ [Page] load not fired ${LOAD_STALL_MS / 1_000}s after the DOM was ready, reading it as it stands: ${url}`);
        stopLoading();
        startCeiling();
        pollText();
      }, LOAD_STALL_MS);
    });

    const settleNow = (): void => {
      if (settled) return;
      settled = true;
      stopSettling();
      clearTimeout(timeout);
      void finish();
    };

    let lastLength = -1;
    let sameReads = 0;
    const pollText = (): void => {
      pollTimer = setTimeout(async () => {
        pollTimer = null;
        if (settled) return;
        let length = -1;
        try {
          const read: unknown = await win.webContents.executeJavaScript(TEXT_LENGTH_SCRIPT);
          if (typeof read === 'number') length = read;
        } catch {
          return;
        }
        if (settled) return;
        sameReads = length === lastLength ? sameReads + 1 : 1;
        lastLength = length;
        if (length >= MIN_TEXT_CHARS && sameReads >= SETTLE_STABLE_READS) {
          settleNow();
          return;
        }
        pollText();
      }, SETTLE_POLL_MS);
    };

    const startCeiling = (): void => {
      settleTimer = setTimeout(() => {
        if (settled) return;
        if (lastLength < 0 || lastLength >= MIN_TEXT_CHARS) {
          settleNow();
          return;
        }
        settleTimer = setTimeout(settleNow, THIN_SETTLE_MS - JS_SETTLE_MS);
      }, JS_SETTLE_MS);
    };

    win.webContents.on('did-finish-load', () => {
      if (settled || settleTimer) return;
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = null;
      startCeiling();
      pollText();
    });

    let navigations = 0;
    let movedItself = false;
    win.webContents.on('did-start-navigation', (details) => {
      if (settled || !details.isMainFrame || details.isSameDocument) return;
      navigations += 1;
      if (navigations === 1) return;
      movedItself = true;
      stopSettling();
      settleTimer = null;
      lastLength = -1;
      sameReads = 0;
    });

    win.webContents.on('did-navigate', (_event, _url, httpResponseCode) => {
      documentStatus = httpResponseCode;
    });

    win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, _validatedURL, isMainFrame) => {
      if (settled) return;
      if (!isMainFrame) return;
      if (errorCode === ABORTED_LOAD) return;
      settled = true;
      clearTimeout(timeout);
      stopSettling();
      teardown();
      reject(new Error(`Failed to load page: ${errorDescription} (${errorCode})`));
    });

    loadURLFollowingIdentity(win.webContents, url).catch((err) => {
      if (settled) return;
      if ((movedItself || stoppedLoading) && (err as { errno?: unknown }).errno === ABORTED_LOAD) return;
      settled = true;
      clearTimeout(timeout);
      stopSettling();
      teardown();
      reject(err);
    });
  });
}

function safeDestroy(win: BrowserWindow): void {
  try {
    if (!win.isDestroyed()) win.destroy();
  } catch {
  }
}
