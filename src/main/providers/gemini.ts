import type { BrowserWindow, WebContents } from 'electron';
import { randomUUID } from 'node:crypto';
import { sleep, waitForPageLoad, INJECTED_SLEEP_JS, INJECTED_WAIT_FOR_JS, INJECTED_INTERCEPT_COPY_JS } from './common';
import { ensureOnPage, landingMayStillRender, PAGE_REUSE } from './pageReuse';
import { executeAutomationWithTimeout, executeWithTimeout, countElements, anchorCounts } from './automationExecutor';
import { PROVIDER_URLS } from '../../shared/types';
import { WORKER_USER_AGENTS } from '../userAgent';
import { applyWorkerUserAgent } from '../clientHints';
import { sendLog } from '../helpers';
import { showLoginWindowIfNeeded } from '../windows';
import { uploadFilesToGemini } from './geminiUpload';
import { getAccountStatus } from './authStatus';
import { syncGeminiModel } from './geminiModelSync';
import {
  GEMINI_COPY_BTN_SELECTOR as COPY_BTN_SELECTOR, GEMINI_INPUT_SELECTOR as INPUT_SELECTOR, GEMINI_NO_ANSWER,
  GEMINI_STOP_SELECTOR, INJECTED_GEMINI_TEMPORARY_JS, INJECTED_GEMINI_WAIT_AND_READ_JS,
} from './geminiReadScript';
import { restoreListNesting, type ListMark } from './geminiListNesting';
import { decodePageImages } from './generatedImages';
import type { ProviderRunResult } from './generatedImages';
import { geminiPromptCap, noteGeminiComposerCut } from './geminiSignInState';
import { geminiPromptTooLongMessage, parseGeminiPromptTooLong } from './geminiPromptTooLong';
import { charsPlusBreaks } from '../../shared/textBudget';
import { buildGeminiAutomationScript } from './geminiSendScript';

export { buildGeminiAutomationScript } from './geminiSendScript';

interface PageRunResult {
  response: string;
  title: string;
  images?: unknown;
  listOutline?: ListMark[];
  cut?: boolean;
}

const MAX_BOUNCE_ATTEMPTS = 5;

export async function runGeminiAutomation(
  workerWin: BrowserWindow,
  prompt: string,
  timeoutMs = 60_000,
  targetUrl: string = PROVIDER_URLS.gemini,
  attachments?: string[],
  wantTitle = false,
  continuingThread = false,
  temporary = false,
): Promise<ProviderRunResult> {
  for (let attempt = 1; ; attempt++) {
    const sendId = randomUUID();
    try {
      return await runGeminiAttempt(workerWin, prompt, timeoutMs, targetUrl, attachments, wantTitle, continuingThread, temporary, sendId);
    } catch (err) {
      if (err instanceof Error && err.message.includes('GEMINI_BOUNCED') && attempt < MAX_BOUNCE_ATTEMPTS) {
        const where = continuingThread ? 'the same thread' : 'a fresh chat';
        sendLog(`⚠️ Gemini aborted mid-generation and bounced the prompt back to the composer — retrying in ${where} (attempt ${attempt + 1}/${MAX_BOUNCE_ATTEMPTS})`);
        continue;
      }
      await logGeminiFailure(workerWin, sendId);
      throw err;
    }
  }
}

export async function logGeminiFailure(workerWin: BrowserWindow, sendId: string): Promise<void> {
  try {
    if (workerWin.isDestroyed() || workerWin.webContents.isDestroyed()) return;
    const wc = workerWin.webContents;
    const snapshot = await executeWithTimeout<unknown>(wc, `(function () {
      var editor = document.querySelector(${JSON.stringify(INPUT_SELECTOR)});
      var responses = document.querySelectorAll('model-response');
      var last = responses[responses.length - 1];
      var answer = last && last.querySelector('message-content');
      var saved = window.__yobiGeminiSendState;
      var state = saved && saved.id === ${JSON.stringify(sendId)} ? saved : null;
      return {
        stage: state ? state.stage : 'before-script',
        elapsedMs: state ? Date.now() - state.startedAt : null,
        ready: document.readyState,
        visibility: document.visibilityState, focus: document.hasFocus(),
        composerChars: editor ? (editor.textContent || '').length : null,
        responses: responses.length, answerChars: answer ? (answer.textContent || '').length : 0,
        generating: !!document.querySelector(${JSON.stringify(GEMINI_STOP_SELECTOR)})
      };
    })()`, 1_500);
    sendLog(`[gemini-send] Failure state: ${JSON.stringify(snapshot)}`);
  } catch {
    sendLog('[gemini-send] Failure state unavailable: the page did not answer the diagnostic probe');
  }
}

async function runGeminiAttempt(
  workerWin: BrowserWindow,
  prompt: string,
  timeoutMs: number,
  targetUrl: string,
  attachments?: string[],
  wantTitle = false,
  continuingThread = false,
  temporary = false,
  sendId = '',
): Promise<ProviderRunResult> {
  const wc = workerWin.webContents;

  applyWorkerUserAgent(wc, WORKER_USER_AGENTS.gemini);

  const landing = await ensureOnPage(wc, targetUrl, PAGE_REUSE.gemini, { continuingThread, temporary });
  const reused = landing === 'reused';
  if (reused) sendLog('♻️ Gemini page kept open — typing straight into it, no reload');
  if (!reused) await waitForInputArea(wc, 15_000);

  await applyVisibilityPatch(wc);
  if (temporary && !continuingThread && !(await wc.executeJavaScript(buildGeminiTemporaryChatScript(), true))) {
    sendLog('⚠️ Gemini has no temporary chat on this page — sending as a normal chat');
  }
  await syncGeminiModel(wc);
  const cap = geminiPromptCap();
  const size = charsPlusBreaks(prompt);
  if (size > cap) throw new Error(geminiPromptTooLongMessage(cap, size));

  if (attachments && attachments.length > 0) {
    const uploadLog = await uploadFilesToGemini(wc, attachments, 120_000);
    for (const line of uploadLog) sendLog(`[gemini-upload] ${line}`);
  }

  const [baseline = 0, responseBaseline = 0] = await anchorCounts(
    wc,
    continuingThread ? [COPY_BTN_SELECTOR, 'model-response'] : [COPY_BTN_SELECTOR],
    landingMayStillRender(wc, landing, { continuingThread }),
  );

  wc.focus();

  let fullyNavigated = false;
  const onFullNavigate = () => { fullyNavigated = true; };
  wc.on('did-navigate', onFullNavigate);

  const autoScript = buildGeminiAutomationScript(prompt, baseline, timeoutMs, COPY_BTN_SELECTOR, wantTitle, continuingThread, temporary, sendId);
  let result: PageRunResult | null = null;

  try {
    try {
      result = await executeAutomationWithTimeout<PageRunResult>(
        wc,
        autoScript,
        timeoutMs,
        'Gemini',
      );
    } catch (err) {
      if (!fullyNavigated) throw err;
    } finally {
      wc.off('did-navigate', onFullNavigate);
    }

    if (!result && fullyNavigated) {
      await waitForPageLoad(wc, 30_000);
      await waitForInputArea(wc, 15_000);
      await applyVisibilityPatch(wc);

      const recoveryBaseline = continuingThread ? baseline : 0;
      const readScript = buildGeminiReadScript(
        recoveryBaseline, timeoutMs, COPY_BTN_SELECTOR, wantTitle, responseBaseline,
      );
      result = await executeAutomationWithTimeout<PageRunResult>(
        wc,
        readScript,
        timeoutMs,
        'Gemini',
      );
    }

    const images = decodePageImages(result?.images);
    if (images.length > 0) sendLog(`🖼️ Gemini drew ${images.length} picture(s) for this answer`);
    if (!result || ((!result.response || result.response.trim() === '') && images.length === 0)) {
      throw new Error('Clipboard interceptor returned empty text');
    }

    return {
      response: restoreListNesting((result.response || '').trim(), result.listOutline ?? []),
      title: (result.title || '').trim(),
      ...(images.length > 0 ? { images } : {}),
      ...(result.cut === true ? { cut: true as const } : {}),
    };
  } catch (caught) {
    const err = await signedOutNoAnswer(caught);
    if (err instanceof Error && err.message.includes('GEMINI_LOGIN_REQUIRED')) {
      await showLoginWindowIfNeeded('Gemini', PROVIDER_URLS.gemini);
    }
    const cut = parseGeminiPromptTooLong(err instanceof Error ? err.message : String(err));
    if (cut) {
      noteGeminiComposerCut(cut.limit);
      sendLog(`⚠️ Gemini's composer kept only ${cut.limit} of ${cut.size} characters — not sent; prompts are now capped at ${geminiPromptCap()}`);
      throw new Error(geminiPromptTooLongMessage(geminiPromptCap(), charsPlusBreaks(prompt)));
    }
    throw err;
  }
}

export async function signedOutNoAnswer(err: unknown): Promise<unknown> {
  if (!(err instanceof Error) || !err.message.includes(GEMINI_NO_ANSWER)) return err;
  const signedIn = await getAccountStatus('gemini').catch(() => true);
  if (signedIn) return err;
  sendLog('⚠️ Gemini produced no answer and its session is signed out — asking for sign-in');
  return new Error('GEMINI_LOGIN_REQUIRED: Gemini produced no answer on a signed-out session');
}

async function applyVisibilityPatch(wc: WebContents): Promise<void> {
  await wc.executeJavaScript(`
    (function patchVisibility() {
      if (window.__yobiVisibilityPatched) {
        window.dispatchEvent(new FocusEvent('focus', { bubbles: false }));
        document.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
        return;
      }
      window.__yobiVisibilityPatched = true;
      try {
        Object.defineProperty(document, 'hidden', { get: function() { return false; }, configurable: true });
        Object.defineProperty(document, 'visibilityState', { get: function() { return 'visible'; }, configurable: true });
      } catch(e) {}
      try {
        document.hasFocus = function() { return true; };
      } catch(e) {}
      document.addEventListener('visibilitychange', function(e) { e.stopImmediatePropagation(); }, true);
      window.addEventListener('blur', function(e) { e.stopImmediatePropagation(); }, true);
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      window.dispatchEvent(new FocusEvent('focus', { bubbles: false }));
      document.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
    })();
    void 0;
  `, false);
}

async function waitForInputArea(wc: WebContents, timeoutMs: number): Promise<void> {
  const INTERVAL = 150;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const n = await countElements(wc, INPUT_SELECTOR);
    if (n > 0) return;
    await sleep(INTERVAL);
  }
  throw new Error('Gemini input area not found after navigation');
}

export function buildGeminiTemporaryChatScript(): string {
  return `
(async function geminiTemporary() {
  ${INJECTED_SLEEP_JS}
  ${INJECTED_WAIT_FOR_JS}
  ${INJECTED_GEMINI_TEMPORARY_JS}
  return await geminiEnterTemporaryChat();
})()`;
}

function buildGeminiReadScript(
  baselineCopyCount: number,
  timeoutMs: number,
  copyBtnSelector: string,
  wantTitle: boolean,
  responseBaseline = 0,
): string {
  const escapedSelector = JSON.stringify(copyBtnSelector);

  return `
(async function geminiRead() {
  var TIMEOUT  = ${timeoutMs};
  var BASELINE = ${baselineCopyCount};
  var RESP_BASELINE = ${responseBaseline};
  var WANT_TITLE = ${wantTitle};
  ${INJECTED_SLEEP_JS}
  ${INJECTED_INTERCEPT_COPY_JS}
  ${INJECTED_GEMINI_WAIT_AND_READ_JS}

  return await geminiWaitAndRead(BASELINE, ${escapedSelector}, {
    idleMs: TIMEOUT, wantTitle: WANT_TITLE, responseBaseline: RESP_BASELINE
  });
})()`;
}
