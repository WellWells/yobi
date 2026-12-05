import { buildGeminiTitleScript } from './geminiTitleScript';
import { INJECTED_READ_IMAGES_JS, MAX_GENERATED_IMAGES, readImagesCall } from './generatedImages';

export const GEMINI_GENERATED_IMAGE_SELECTOR = 'generated-image img';
export const GEMINI_GENERATED_GIF_SELECTOR = 'generated-video img';
const PICTURE_HOLDER_SELECTOR = 'generated-image, generated-video';
const IMAGE_LOAD_MS = 30_000;

export const GEMINI_INPUT_SELECTOR =
  'rich-textarea div[contenteditable="true"], div.ql-editor[contenteditable="true"], div[contenteditable="true"][role="textbox"]';

export const GEMINI_COPY_BTN_SELECTOR = 'copy-button button';

export const GEMINI_NO_ANSWER = 'GEMINI_NO_ANSWER';

export const GEMINI_STOP_SELECTOR =
  '[data-test-id="send-button-container"] mat-icon[fonticon="stop"], [data-test-id="stop-button"]';

export const GEMINI_NEW_CHAT_SELECTOR = '[data-test-id="new-chat-button"] a[href="/app"]';

export const GEMINI_TEMPORARY_CHAT_BUTTON_SELECTOR = 'mat-icon[fonticon="gemini_chat_temp"]';

export const GEMINI_TEMPORARY_CHAT_ACTIVE_SELECTOR = 'chat-window.is-temporary-chat';

export const INJECTED_GEMINI_TEMPORARY_JS = `async function geminiEnterTemporaryChat() {
  function active() {
    return !!document.querySelector(${JSON.stringify(GEMINI_TEMPORARY_CHAT_ACTIVE_SELECTOR)});
  }
  if (active()) return true;
  var icon = document.querySelector(${JSON.stringify(GEMINI_TEMPORARY_CHAT_BUTTON_SELECTOR)});
  var btn = icon && icon.closest('button');
  if (!btn) return false;
  btn.click();
  try {
    await waitFor(active, 'temporary chat', 5000, 150);
  } catch (e) {}
  return active();
}`;

export const GEMINI_LIST_OUTLINE_FN = `function geminiListOutline(root) {
  var marks = [];
  function isList(el) {
    return el.tagName === 'UL' || el.tagName === 'OL';
  }
  function walkItem(li, depth) {
    marks.push({ item: true, depth: depth });
    var sawFirstBlock = false;
    for (var i = 0; i < li.children.length; i++) {
      var child = li.children[i];
      if (isList(child)) {
        walkList(child, depth + 1);
      } else if ((child.textContent || '').trim()) {
        if (sawFirstBlock) marks.push({ item: false, depth: depth });
        sawFirstBlock = true;
        walk(child);
      }
    }
  }
  function walkList(list, depth) {
    for (var i = 0; i < list.children.length; i++) {
      if (list.children[i].tagName === 'LI') walkItem(list.children[i], depth);
    }
  }
  function walk(el) {
    if (el.tagName === 'RESPONSE-ELEMENT') return;
    for (var i = 0; i < el.children.length; i++) {
      if (isList(el.children[i])) walkList(el.children[i], 1);
      else walk(el.children[i]);
    }
  }
  walk(root);
  return marks;
}`;

export const INJECTED_GEMINI_WAIT_AND_READ_JS = `async function geminiWaitAndRead(baseline, copyBtnSel, opts) {
  opts = opts || {};
  var IDLE_LIMIT = opts.idleMs === undefined ? 300000 : opts.idleMs;
  var STABLE_MS = opts.stableMs === undefined ? 2500 : opts.stableMs;
  var STUCK_MS = opts.stuckMs === undefined ? 60000 : opts.stuckMs;
  var BOUNCE_MS = opts.bounceMs === undefined ? 3000 : opts.bounceMs;
  var POLL_MS = opts.pollMs === undefined ? 400 : opts.pollMs;
  var REVEAL_STALL_MS = opts.revealStallMs === undefined ? 3000 : opts.revealStallMs;
  var WANT_TITLE = !!opts.wantTitle;
  var RESP_BASELINE = opts.responseBaseline === undefined ? 0 : opts.responseBaseline;
  var IMAGE_LOAD_MS = opts.imageLoadMs === undefined ? ${IMAGE_LOAD_MS} : opts.imageLoadMs;
  var PICTURE_HOLDER_SEL = ${JSON.stringify(PICTURE_HOLDER_SELECTOR)};
  ${INJECTED_READ_IMAGES_JS}
  ${GEMINI_LIST_OUTLINE_FN}

  function textCopyButtons(root) {
    var all = root.querySelectorAll(copyBtnSel);
    var own = [];
    for (var i = 0; i < all.length; i++) {
      if (!all[i].closest(PICTURE_HOLDER_SEL)) own.push(all[i]);
    }
    return own;
  }
  function pictureHolders(root) {
    var all = root ? root.querySelectorAll(PICTURE_HOLDER_SEL) : [];
    var out = [];
    for (var i = 0; i < all.length; i++) {
      if (all[i].tagName !== 'GENERATED-VIDEO' || all[i].querySelector('img')) out.push(all[i]);
    }
    return out;
  }
  function pictureState() {
    var holders = pictureHolders(lastResponse());
    var loaded = 0;
    for (var i = 0; i < holders.length; i++) {
      var img = holders[i].querySelector('img');
      if (img && img.complete && img.naturalWidth > 0) loaded++;
    }
    return { count: holders.length, loaded: loaded };
  }
  function picturesReady(state) {
    return state.count > 0 && state.loaded === state.count;
  }

  function lastResponse() {
    var responses = document.querySelectorAll('model-response');
    if (responses.length <= RESP_BASELINE) return null;
    return responses[responses.length - 1];
  }
  function readAnswerText() {
    var last = lastResponse();
    if (last) {
      var md = last.querySelector('message-content .markdown, .markdown');
      if (md && (md.innerText || '').trim()) return (md.innerText || '').trim();
      if (pictureHolders(last).length) return '';
      var mc = last.querySelector('message-content');
      if (mc && (mc.innerText || '').trim()) return (mc.innerText || '').trim();
      return '';
    }
    if (RESP_BASELINE > 0) return '';
    var allMc = document.querySelectorAll('message-content');
    if (allMc.length > 0) return (allMc[allMc.length - 1].innerText || '').trim();
    return '';
  }
  function isGenerating() {
    var c = document.querySelector('[data-test-id="send-button-container"]');
    if (c && c.querySelector('mat-icon[fonticon="stop"]')) return true;
    return !!document.querySelector('[data-test-id="stop-button"]');
  }
  function turnComplete() {
    var last = lastResponse();
    return !!(last && last.querySelector('message-actions'));
  }
  function copyButton() {
    var last = lastResponse();
    if (last) return textCopyButtons(last)[0] || null;
    if (RESP_BASELINE > 0) return null;
    var all = textCopyButtons(document);
    return all.length > baseline ? all[all.length - 1] : null;
  }
  function copyButtonReady() {
    if (!copyButton()) return false;
    var pics = pictureState();
    return pics.count === 0 || picturesReady(pics);
  }
  function composerHasText() {
    var el = document.querySelector(${JSON.stringify(GEMINI_INPUT_SELECTOR)});
    return !!el && !!(el.innerText || '').trim();
  }
  function pendingTokens() {
    var last = lastResponse();
    return last ? last.querySelectorAll('span.pending') : [];
  }
  function snackbarText() {
    var el = document.querySelector('.mdc-snackbar__label, simple-snack-bar, mat-snack-bar-container');
    return el ? (el.innerText || '').trim() : '';
  }

  var lastLen = -1;
  var lastPics = '';
  var lastChangeAt = null;
  var stableSince = null;
  var sawAnswer = false;
  var bounceSince = null;
  var lastPending = 0;
  var revealStalledSince = null;
  var cut = false;

  while (true) {
    if (copyButtonReady()) break;
    var pending = pendingTokens();
    if (pending.length > 0 && pending.length === lastPending && !isGenerating()) {
      if (revealStalledSince === null) revealStalledSince = Date.now();
      if (Date.now() - revealStalledSince >= REVEAL_STALL_MS) {
        for (var p = 0; p < pending.length; p++) pending[p].classList.remove('pending');
        pending = pendingTokens();
        revealStalledSince = null;
      }
    } else {
      revealStalledSince = null;
    }
    lastPending = pending.length;
    if (composerHasText()) {
      if (bounceSince === null) bounceSince = Date.now();
      if (Date.now() - bounceSince >= BOUNCE_MS) {
        var toast = snackbarText();
        throw new Error('GEMINI_BOUNCED: generation aborted and the prompt returned to the composer' + (toast ? ' — ' + toast : ''));
      }
    } else {
      bounceSince = null;
    }
    var text = readAnswerText();
    var pics = pictureState();
    var picsKey = pics.count + '/' + pics.loaded;
    if (text.length > 0 || pics.count > 0) sawAnswer = true;
    if (text.length !== lastLen || picsKey !== lastPics) {
      lastLen = text.length;
      lastPics = picsKey;
      lastChangeAt = Date.now();
      stableSince = null;
    } else if (isGenerating() && !turnComplete() && Date.now() - lastChangeAt < STUCK_MS) {
      stableSince = null;
    } else if ((text.length > 0 || picturesReady(pics)) && (pics.count === 0 || picturesReady(pics)) && !composerHasText()
        && pending.length === 0) {
      if (stableSince === null) stableSince = Date.now();
      if (Date.now() - stableSince >= STABLE_MS) { cut = isGenerating() && !turnComplete(); break; }
    } else {
      stableSince = null;
    }
    if (lastChangeAt !== null && Date.now() - lastChangeAt > IDLE_LIMIT) {
      if (sawAnswer && (lastLen > 0 || pics.loaded > 0)) { cut = isGenerating() && !turnComplete(); break; }
      if (isGenerating()) {
        throw new Error('Gemini is still generating but produced no visible answer before the response timeout');
      }
      if (!document.querySelector(${JSON.stringify(GEMINI_INPUT_SELECTOR)}) &&
          document.querySelector('a[href^="https://accounts.google.com/"]')) {
        throw new Error('GEMINI_LOGIN_REQUIRED: Gemini shows a sign-in page without a composer');
      }
      throw new Error('Gemini automation timed out waiting for a visible answer (${GEMINI_NO_ANSWER}: idle, nothing generating)');
    }
    await sleep(POLL_MS);
  }

  await sleep(150);

  var title = '';
  if (WANT_TITLE) {
    try {
      title = await ${buildGeminiTitleScript()};
    } catch(e) {}
  }

  var response = '';
  var listOutline = [];
  var lastCopyBtn = copyButton();
  if (lastCopyBtn) {
    response = (await interceptCopy(lastCopyBtn)) || '';
    var rendered = lastResponse();
    var markdown = rendered && rendered.querySelector('message-content .markdown, .markdown');
    if (response && markdown) listOutline = geminiListOutline(markdown);
  }
  if (!response) response = readAnswerText();

  var images = [];
  var answer = lastResponse();
  if (answer && pictureHolders(answer).length) {
    var loadDeadline = Date.now() + IMAGE_LOAD_MS;
    while (!picturesReady(pictureState()) && Date.now() < loadDeadline) await sleep(300);
    images = await ${readImagesCall(`answer.querySelectorAll(${JSON.stringify(GEMINI_GENERATED_IMAGE_SELECTOR)})`)};
    var gifs = await ${readImagesCall(`answer.querySelectorAll(${JSON.stringify(GEMINI_GENERATED_GIF_SELECTOR)})`, { gifOnly: true, maxCountExpression: `${MAX_GENERATED_IMAGES} - images.length` })};
    images = images.concat(gifs);
  }
  if (!response && images.length === 0) throw new Error('Gemini answer element present but its text was empty');
  return { response: response, title: title, images: images, listOutline: listOutline, cut: cut };
}`;
