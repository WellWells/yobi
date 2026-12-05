import {
  PPLX_COMPOSER_BOX_SELECTOR,
  PPLX_INPUT_SELECTORS,
  PPLX_RESPONSE_SELECTOR,
  PPLX_STOP_ICON_ID,
} from './perplexityReadScript';

export const PPLX_SUBMIT_ICON_IDS = ['#pplx-icon-arrow-up', '#pplx-icon-arrow-right'];

export const PPLX_SUBMIT_JS = `async function perplexitySubmit(promptText, opts) {
  opts = opts || {};
  var FIND_MS    = opts.findMs    === undefined ? 15000 : opts.findMs;
  var FILL_MS    = opts.fillMs    === undefined ? 15000 : opts.fillMs;
  var SEND_MS    = opts.sendMs    === undefined ? 15000 : opts.sendMs;
  var ACCEPT_MS  = opts.acceptMs  === undefined ? 2500  : opts.acceptMs;
  var CONFIRM_MS = opts.confirmMs === undefined ? 3000  : opts.confirmMs;
  var RETRY_MS   = opts.retryMs   === undefined ? 150   : opts.retryMs;
  var CLICK_TRIES = opts.clickTries === undefined ? 3   : opts.clickTries;

  var INPUT_SELECTORS = ${JSON.stringify(PPLX_INPUT_SELECTORS)};
  var SUBMIT_ICON_IDS = ${JSON.stringify(PPLX_SUBMIT_ICON_IDS)};
  var STOP_ICON_ID = ${JSON.stringify(PPLX_STOP_ICON_ID)};
  var answersAtClick = -1;

  function getComposer() {
    for (var i = 0; i < INPUT_SELECTORS.length; i++) {
      var el = document.querySelector(INPUT_SELECTORS[i]);
      if (el) return el;
    }
    return null;
  }

  function composerText() {
    var el = getComposer();
    return el ? (el.innerText || '').trim() : '';
  }

  function submitIconHref(useEl) {
    return useEl.getAttribute('href') || useEl.getAttribute('xlink:href') || '';
  }

  function buttonWearsIcon(button, iconIds) {
    var uses = button.querySelectorAll('use');
    for (var i = 0; i < uses.length; i++) {
      var href = submitIconHref(uses[i]);
      for (var k = 0; k < iconIds.length; k++) {
        if (href === iconIds[k]) return true;
      }
    }
    return false;
  }

  function askContainer() {
    return document.querySelector(${JSON.stringify(PPLX_COMPOSER_BOX_SELECTOR)});
  }

  function isOff(button) {
    return button.disabled || button.getAttribute('aria-disabled') === 'true';
  }

  function inlineActionButton() {
    var container = askContainer();
    if (!container) return null;
    var buttons = container.querySelectorAll('button');
    var found = null;
    for (var i = 0; i < buttons.length; i++) {
      var button = buttons[i];
      if (button.querySelector('use')) continue;
      if (button.hasAttribute('aria-haspopup') || button.hasAttribute('aria-pressed')) continue;
      if (found) return null;
      found = button;
    }
    return found;
  }

  var idleAction = null;
  function noteIdleAction() {
    if (idleAction) return;
    var button = inlineActionButton();
    if (button) idleAction = { label: button.getAttribute('aria-label') || '', off: isOff(button) };
  }

  function inlineSubmitControl() {
    var button = inlineActionButton();
    if (!button || !idleAction || !composerText() || isOff(button)) return null;
    var label = button.getAttribute('aria-label') || '';
    return label !== idleAction.label || idleAction.off ? button : null;
  }

  function isGenerating() {
    var container = askContainer();
    if (!container) return false;
    var buttons = container.querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) {
      if (buttonWearsIcon(buttons[i], [STOP_ICON_ID])) return true;
    }
    return false;
  }

  function answerCount() {
    return document.querySelectorAll(${JSON.stringify(PPLX_RESPONSE_SELECTOR)}).length;
  }

  function readySubmitControl() {
    var container = askContainer();
    if (!container) return null;
    var buttons = container.querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) {
      var button = buttons[i];
      if (!buttonWearsIcon(button, SUBMIT_ICON_IDS)) continue;
      if (isOff(button)) continue;
      return button;
    }
    return inlineSubmitControl();
  }

  function clearComposer(el) {
    el.focus();
    var range = document.createRange();
    range.selectNodeContents(el);
    var selection = window.getSelection();
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
    el.dispatchEvent(new InputEvent('beforeinput', {
      bubbles: true, cancelable: true, inputType: 'deleteContentBackward'
    }));
  }

  async function emptyComposer() {
    var el = getComposer();
    if (!el) return false;
    if (!composerText()) return true;
    clearComposer(el);
    try {
      await waitFor(function() { return !composerText(); }, 'Perplexity composer cleared', ACCEPT_MS, 60);
      return true;
    } catch (e) {
      return false;
    }
  }

  async function fillOnce() {
    if (!await emptyComposer()) return false;
    var el = getComposer();
    if (!el) return false;
    noteIdleAction();

    el.focus();
    var dt = new DataTransfer();
    dt.setData('text/plain', promptText);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    try {
      await waitFor(function() { return !!composerText(); }, 'prompt in Perplexity composer', ACCEPT_MS, 60);
      return true;
    } catch (e) {}

    try { document.execCommand('insertText', false, promptText); } catch (e) {}
    try {
      await waitFor(function() { return !!composerText(); }, 'prompt in Perplexity composer', ACCEPT_MS, 60);
      return true;
    } catch (e) {}
    return false;
  }

  async function fillComposer() {
    var deadline = Date.now() + FILL_MS;
    while (Date.now() < deadline) {
      if (await fillOnce()) return true;
      await sleep(RETRY_MS);
    }
    return false;
  }

  function sendLanded() {
    if (answersAtClick >= 0 && answerCount() > answersAtClick) return true;
    if (isGenerating()) return true;
    var el = getComposer();
    return !!el && !composerText();
  }

  async function confirmSent() {
    try {
      await waitFor(sendLanded, 'Perplexity accepted the prompt', CONFIRM_MS, 60);
      return true;
    } catch (e) {
      return false;
    }
  }

  await waitFor(function() { return !!getComposer(); }, 'Perplexity input area', FIND_MS, 200);

  if (!await fillComposer()) {
    throw new Error('Perplexity never registered the prompt (the composer would not take it)');
  }

  var sent = false;
  var clicks = 0;
  var deadline = Date.now() + SEND_MS;
  while (!sent && clicks < CLICK_TRIES && Date.now() < deadline) {
    if (clicks > 0 && sendLanded()) { sent = true; break; }
    if (!composerText() && !await fillComposer()) break;
    var button = readySubmitControl();
    if (!button) {
      await sleep(RETRY_MS);
      continue;
    }
    if (clicks === 0) answersAtClick = answerCount();
    button.click();
    clicks += 1;
    sent = await confirmSent();
  }

  if (!sent && composerText() && !isGenerating()) {
    var el = getComposer();
    el.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true
    }));
    await sleep(40);
    el.dispatchEvent(new KeyboardEvent('keyup', {
      key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true
    }));
    sent = await confirmSent();
  }

  if (!sent) {
    throw new Error('Perplexity never accepted the prompt (the send control never took a click)');
  }
}`;
