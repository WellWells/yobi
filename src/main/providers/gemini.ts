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
  GEMINI_COPY_BTN_SELECTOR as COPY_BTN_SELECTOR,
  GEMINI_INPUT_SELECTOR as INPUT_SELECTOR,
  GEMINI_NEW_CHAT_SELECTOR,
  GEMINI_NO_ANSWER,
  GEMINI_STOP_SELECTOR,
  INJECTED_GEMINI_TEMPORARY_JS,
  INJECTED_GEMINI_WAIT_AND_READ_JS,
} from './geminiReadScript';
import { restoreListNesting, type ListMark } from './geminiListNesting';
import { decodePageImages, INJECTED_RECORD_PAGE_BLOBS_JS } from './generatedImages';
import type { ProviderRunResult } from './generatedImages';
import { GEMINI_SIGNED_OUT_PROMPT_CAP, geminiPromptCap, noteGeminiComposerCut } from './geminiSignInState';
import { GEMINI_PROMPT_TOO_LONG, geminiPromptTooLongMessage, parseGeminiPromptTooLong } from './geminiPromptTooLong';
import { charsPlusBreaks } from '../../shared/textBudget';

/** What the page script returns: the pictures still base64, checked by `decodePageImages`. */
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

/**
 * Where the send stood when it failed. Only this attempt's state counts: a kept page still holds
 * the previous send's. Skipped once the worker is gone (closed, or replaced for a sign-in): there
 * is no page to ask, and waiting on it only delays the failure.
 */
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
  // First of all: the switch is a fresh conversation, which would drop the model pick and uploads.
  if (temporary && !continuingThread && !(await wc.executeJavaScript(buildGeminiTemporaryChatScript(), true))) {
    sendLog('⚠️ Gemini has no temporary chat on this page — sending as a normal chat');
  }
  // Before anything is typed: the model and thinking switch apply to the next message only.
  await syncGeminiModel(wc);
  // The picker read just now can have shown the page signed out: a prompt sized for the signed-in
  // cap would lose its tail on the page, so it is refused before anything is typed or uploaded.
  const cap = geminiPromptCap();
  const size = charsPlusBreaks(prompt);
  if (size > cap) throw new Error(geminiPromptTooLongMessage(cap, size));

  if (attachments && attachments.length > 0) {
    const uploadLog = await uploadFilesToGemini(wc, attachments, 120_000);
    for (const line of uploadLog) sendLog(`[gemini-upload] ${line}`);
  }

  // Only a freshly loaded thread can still be rendering earlier answers in: a kept page finished
  // its last turn under this same lane, and a new conversation's landing page has none. Both
  // counts are sampled together, so a thread pays one settle rather than one per selector.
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
    // A picture with no words is an answer; nothing at all is not.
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
    // The page kept less than the whole prompt and nothing was sent. No login window: a scheduled
    // flow or a bot must not open one. Reported in the cap the next prompt is sized for.
    const cut = parseGeminiPromptTooLong(err instanceof Error ? err.message : String(err));
    if (cut) {
      noteGeminiComposerCut(cut.limit);
      sendLog(`⚠️ Gemini's composer kept only ${cut.limit} of ${cut.size} characters — not sent; prompts are now capped at ${geminiPromptCap()}`);
      throw new Error(geminiPromptTooLongMessage(geminiPromptCap(), charsPlusBreaks(prompt)));
    }
    throw err;
  }
}

/**
 * Gemini went idle with nothing to show. Signed out, signing in is what the user can do about it:
 * a sign-in error (login window, provider fallback as `signIn`). Signed in, it stays a no-answer
 * failure — fallback still moves on, and nobody is told to sign in to an account that already is.
 * An unreadable cookie store counts as signed in, so a doubt never opens a login window.
 */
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

/** Resolves true once the page is a temporary chat, false where Gemini offers none. */
export function buildGeminiTemporaryChatScript(): string {
  return `
(async function geminiTemporary() {
  ${INJECTED_SLEEP_JS}
  ${INJECTED_WAIT_FOR_JS}
  ${INJECTED_GEMINI_TEMPORARY_JS}
  return await geminiEnterTemporaryChat();
})()`;
}

export function buildGeminiAutomationScript(
  prompt: string,
  baselineCopyCount: number,
  timeoutMs: number,
  copyBtnSelector: string,
  wantTitle: boolean,
  continuingThread = false,
  temporary = false,
  /** Tags the page's send state, so a failure log never reads a kept page's earlier send. */
  sendId = '',
): string {
  const escapedPrompt = JSON.stringify(prompt);
  const escapedSelector = JSON.stringify(copyBtnSelector);
  const escapedInputSelector = JSON.stringify(INPUT_SELECTOR);

  return `
(async function geminiAutomate() {
  var TIMEOUT  = ${timeoutMs};
  var BASELINE = ${baselineCopyCount};
  var COPY_SEL = ${escapedSelector};
  var INPUT_SEL = ${escapedInputSelector};
  var PROMPT = ${escapedPrompt};
  var WANT_TITLE = ${wantTitle};
  var CONTINUING = ${continuingThread};
  var TEMPORARY = ${temporary && !continuingThread};
  var SEND_STATE = { id: ${JSON.stringify(sendId)}, stage: 'preparing', startedAt: Date.now() };
  window.__yobiGeminiSendState = SEND_STATE;
  // Before the send, so the answer's GIF blobs are kept whole as the page makes them.
  ${INJECTED_RECORD_PAGE_BLOBS_JS}
  var SAFE_CAP = ${GEMINI_SIGNED_OUT_PROMPT_CAP};
  var TOO_LONG_TAG = ${JSON.stringify(GEMINI_PROMPT_TOO_LONG)};
  ${INJECTED_SLEEP_JS}
  ${INJECTED_WAIT_FOR_JS}
  ${INJECTED_INTERCEPT_COPY_JS}
  ${INJECTED_GEMINI_WAIT_AND_READ_JS}
  ${INJECTED_GEMINI_TEMPORARY_JS}

  await waitFor(function() {
    return !!document.querySelector(INPUT_SEL);
  }, 'input area', 15000, 150);

  function getComposer() {
    return document.querySelector(INPUT_SEL);
  }
  function composerText() {
    var el = getComposer();
    return el ? (el.innerText || '').trim() : '';
  }

  if (!getComposer()) throw new Error('Gemini input area not found — is the page logged in?');

  function countResponses() {
    return document.querySelectorAll('model-response').length;
  }
  function generationActive() {
    return !!document.querySelector(${JSON.stringify(GEMINI_STOP_SELECTOR)});
  }
  function readySendButton() {
    var container = document.querySelector('[data-test-id="send-button-container"]');
    if (!container) return null;
    var btn = container.querySelector('button');
    if (!btn || btn.disabled) return null;
    var wrap = btn.closest('gem-icon-button');
    if (wrap) {
      if (wrap.getAttribute('aria-disabled') === 'true') return null;
      if (wrap.classList.contains('gem-button-disabled')) return null;
      if (wrap.hasAttribute('inert')) return null;
    }
    return btn;
  }

  if (!CONTINUING && countResponses() > 0) {
    var newChatBtn = document.querySelector(${JSON.stringify(GEMINI_NEW_CHAT_SELECTOR)});
    if (newChatBtn) {
      newChatBtn.click();
      try {
        await waitFor(function() { return countResponses() === 0; }, 'new chat ready', 5000, 200);
      } catch(e) {}
    }
  }

  // The runner switched before syncing the model and uploading; a new chat started just above
  // can have left that, so check again (a no-op on a page that already is one).
  if (TEMPORARY) await geminiEnterTemporaryChat();

  function placeCursorAtEnd(el) {
    try {
      el.focus();
      var range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    } catch (e) {}
  }

  function fillViaEvents(el) {
    el.focus();
    document.execCommand('selectAll', false, null);
    // The browser emits the editor input; adding synthetic events can stall signed-in sends.
    document.execCommand('insertText', false, PROMPT);
  }

  function fillViaDom(el) {
    while (el.firstChild) el.removeChild(el.firstChild);
    var lines = PROMPT.split('\\n');
    for (var i = 0; i < lines.length; i++) {
      var p = document.createElement('p');
      if (lines[i]) { p.textContent = lines[i]; } else { p.appendChild(document.createElement('br')); }
      el.appendChild(p);
    }
    el.classList.remove('ql-blank');
    el.dispatchEvent(new InputEvent('input', {
      bubbles: true, cancelable: true, inputType: 'insertText'
    }));
  }

  async function fillComposer() {
    var deadline = Date.now() + 15000;
    var attempt = 0;
    while (Date.now() < deadline) {
      var el = getComposer();
      if (el) {
        attempt++;
        fillViaEvents(el);
        await sleep(150);
        if (composerText()) return true;
        el = getComposer();
        if (el && attempt >= 2) {
          fillViaDom(el);
          await sleep(150);
          if (composerText()) return true;
        }
      }
      await sleep(250);
    }
    return false;
  }

  // Signed out, the composer silently keeps only the first 32,000 characters and the send button
  // stays enabled, so the only check is the composer itself, after filling and before clicking.
  // Lone surrogates may come back as U+FFFD; whitespace (Quill's breaks, nbsp, U+FEFF) is skipped.
  function norm(s) {
    return String(s || '')
      .replace(/[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])|(?<![\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]/g, '\\uFFFD')
      .replace(/\\s+/g, '');
  }
  var EXP = PROMPT.replace(/\\r\\n?/g, '\\n');
  var EXP_SQ = norm(EXP);
  var TAIL = EXP_SQ.length > 0 ? EXP_SQ.slice(-200) : '';

  function quillOf(el) {
    var container = el && el.closest ? el.closest('.ql-container') : null;
    var quill = container ? container.__quill : null;
    return quill && typeof quill.getText === 'function' ? quill : null;
  }
  // How much of the prompt, in the page's own unit ('\\n' = 1), the composer text covers: up to the
  // next non-space character after what it holds; 0 when it does not hold the prompt's start.
  function keptOfPrompt(got) {
    if (EXP_SQ.slice(0, got.length) !== got) return 0;
    var seen = 0;
    for (var i = 0; i < EXP.length; i++) {
      if (/\\s/.test(EXP.charAt(i))) continue;
      if (seen === got.length) return i;
      seen++;
    }
    return EXP.length;
  }
  // Quill's model is what Gemini sends; innerText would count every break twice.
  function composerSnapshot(el) {
    var quill = quillOf(el);
    if (quill) {
      var text = quill.getText();
      return { text: text, kept: typeof quill.getLength === 'function' ? quill.getLength() - 1 : keptOfPrompt(norm(text)) };
    }
    var raw = el ? (el.textContent || '') : '';
    return { text: raw, kept: keptOfPrompt(norm(raw)) };
  }
  function judge(snap) {
    var got = norm(snap.text);
    if (got.length < EXP_SQ.length) return 'short';
    return !TAIL || got.slice(-TAIL.length) === TAIL ? 'whole' : 'mismatch';
  }
  function clearComposer(el) {
    if (!el) return;
    var quill = quillOf(el);
    try { if (quill && typeof quill.deleteText === 'function') quill.deleteText(0, quill.getLength(), 'user'); } catch (e) {}
    if (norm(el.textContent).length > 0) {
      try {
        placeCursorAtEnd(el);
        document.execCommand('selectAll', false, null);
        document.execCommand('delete', false, null);
      } catch (e) {}
    }
    if (norm(el.textContent).length > 0) {
      while (el.firstChild) el.removeChild(el.firstChild);
      el.classList.add('ql-blank');
      el.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'deleteContentBackward' }));
    }
  }
  async function verifyComposerHoldsPrompt(el) {
    var snap = composerSnapshot(el);
    // Only a prompt the signed-out cap can cut waits for the composer to settle; others judge at once.
    if (EXP.length > SAFE_CAP) {
      var last = norm(snap.text).length;
      for (var i = 0; i < 2; i++) {
        await sleep(150);
        snap = composerSnapshot(getComposer() || el);
        var now = norm(snap.text).length;
        if (now === last) break;
        last = now;
      }
    }
    var verdict = judge(snap);
    if (verdict === 'whole') return;
    clearComposer(getComposer() || el);
    // A cap keeps the prompt's start, at least the signed-out 32,000 (measured: never less). Less,
    // or text that is not the prompt's start, is a fill that went wrong, not a cap to remember.
    var head = norm(snap.text);
    if (EXP.length > SAFE_CAP && verdict === 'short' && snap.kept >= SAFE_CAP && EXP_SQ.slice(0, head.length) === head) {
      throw new Error(TOO_LONG_TAG + ': Gemini keeps only ' + snap.kept + ' of ' + EXP.length
        + ' characters; the end of the prompt is missing, so it was not sent');
    }
    throw new Error('Gemini composer never registered the whole prompt, so it was not sent');
  }

  async function submitPrompt() {
    SEND_STATE.stage = 'filling-composer';
    var filled = await fillComposer();
    if (!filled) {
      throw new Error('Gemini composer never accepted the prompt text after retries (editor not ready)');
    }

    var sendBtn = null;
    try {
      await waitFor(function() {
        var b = readySendButton();
        if (b) { sendBtn = b; return true; }
        return false;
      }, 'send button clickable', 8000, 100);
    } catch(e) {
      throw new Error('Gemini send button never became clickable within 8s (composer had text but send stayed disabled)');
    }
    await verifyComposerHoldsPrompt(getComposer());
    SEND_STATE.stage = 'submitting';
    sendBtn.click();

    var landed = false;
    try {
      await waitFor(function() {
        return !readySendButton() || !composerText();
      }, 'send landed', 2000, 100);
      landed = true;
    } catch(e) {}

    if (!landed) {
      var enterTarget = getComposer();
      if (enterTarget) {
        enterTarget.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Enter', code: 'Enter', keyCode: 13,
          bubbles: true, cancelable: true
        }));
        await sleep(50);
        enterTarget.dispatchEvent(new KeyboardEvent('keyup', {
          key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true
        }));
      }
    }
  }

  if (CONTINUING) {
    try {
      await waitFor(function() { return countResponses() > 0; }, 'thread history', 10000, 200);
    } catch(e) {}
  }

  BASELINE = document.querySelectorAll(COPY_SEL).length;
  var respBaseline = countResponses();
  await submitPrompt();

  var started = false;
  SEND_STATE.stage = 'waiting-for-generation';
  try {
    await waitFor(function() {
      return countResponses() > respBaseline || generationActive();
    }, 'generation started', 12000, 250);
    started = true;
  } catch(e) {}

  if (!started) {
    await submitPrompt();
    try {
      await waitFor(function() {
        return countResponses() > respBaseline || generationActive();
      }, 'generation started (retry)', 12000, 250);
      started = true;
    } catch(e) {}
  }

  if (!started) {
    if (composerText()) {
      throw new Error('GEMINI_BOUNCED: prompt bounced back to the composer without starting a generation');
    }
    throw new Error('Gemini accepted the prompt but never started generating a response (reused conversation or rate limit)');
  }

  SEND_STATE.stage = 'reading-response';
  return await geminiWaitAndRead(BASELINE, COPY_SEL, {
    idleMs: TIMEOUT, wantTitle: WANT_TITLE, responseBaseline: respBaseline
  });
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
