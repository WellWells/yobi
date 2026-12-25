import { INJECTED_SLEEP_JS, INJECTED_WAIT_FOR_JS, INJECTED_INTERCEPT_COPY_JS } from './common';
import {
  GEMINI_INPUT_SELECTOR as INPUT_SELECTOR, GEMINI_NEW_CHAT_SELECTOR, GEMINI_STOP_SELECTOR,
  INJECTED_GEMINI_TEMPORARY_JS, INJECTED_GEMINI_WAIT_AND_READ_JS,
} from './geminiReadScript';
import { INJECTED_RECORD_PAGE_BLOBS_JS } from './generatedImages';
import { GEMINI_SIGNED_OUT_PROMPT_CAP } from './geminiSignInState';
import { GEMINI_PROMPT_TOO_LONG } from './geminiPromptTooLong';

export function buildGeminiAutomationScript(
  prompt: string,
  baselineCopyCount: number,
  timeoutMs: number,
  copyBtnSelector: string,
  wantTitle: boolean,
  continuingThread = false,
  temporary = false,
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
