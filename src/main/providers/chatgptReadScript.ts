import {
  CHATGPT_ASSISTANT_TURN_SELECTOR, CHATGPT_IMAGE_GALLERY_SELECTOR, CHATGPT_MESSAGE_ID_JS, CHATGPT_STOP_SELECTOR,
} from './chatgptSendScript';
import { INJECTED_READ_IMAGES_JS, MAX_GENERATED_IMAGE_BYTES, MAX_GENERATED_IMAGES, readImagesCall } from './generatedImages';

const IMAGE_LOAD_MS = 60_000;
const SANDBOX_FETCH_MS = 30_000;

export const CHATGPT_SANDBOX_PICTURE_RE = /sandbox:(\/mnt\/data\/[^\s"'`<>()[\]]+?\.(?:gif|png|jpe?g|webp))(?![\w.-])/gi;

export const CHATGPT_READ_JS = `async function chatgptWaitAndRead(submitted, opts) {
  opts = opts || {};
  submitted = submitted || {};
  var baseline = typeof submitted.assistantBaseline === 'number' ? submitted.assistantBaseline : 0;
  var seenTurn = submitted.lastAssistantTurn || null;
  var seenId = submitted.lastAssistantId || null;
  var TIMEOUT = opts.timeoutMs === undefined ? 300000 : opts.timeoutMs;
  var STUCK_MS = opts.stuckMs === undefined ? 60000 : opts.stuckMs;
  var POLL_MS = opts.pollMs === undefined ? 250 : opts.pollMs;
  var STABLE_POLLS = opts.stablePolls === undefined ? 3 : opts.stablePolls;
  var WAIT_MS = opts.waitMs === undefined ? 350 : opts.waitMs;
  var EMPTY_SETTLE_MS = opts.emptySettleMs === undefined ? 2500 : opts.emptySettleMs;
  var IMAGE_LOAD_MS = opts.imageLoadMs === undefined ? ${IMAGE_LOAD_MS} : opts.imageLoadMs;
  var GALLERY_SEL = ${JSON.stringify(CHATGPT_IMAGE_GALLERY_SELECTOR)};
  var SANDBOX_FETCH_MS = opts.sandboxFetchMs === undefined ? ${SANDBOX_FETCH_MS} : opts.sandboxFetchMs;
  ${CHATGPT_MESSAGE_ID_JS}
  ${INJECTED_READ_IMAGES_JS}

  function fetchWithin(url, init) {
    var controller = new AbortController();
    var timer = setTimeout(function() { controller.abort(); }, SANDBOX_FETCH_MS);
    init = init || {};
    init.signal = controller.signal;
    return fetch(url, init).finally(function() { clearTimeout(timer); });
  }
  function readAsBase64(blob) {
    return new Promise(function(resolve) {
      var reader = new FileReader();
      reader.onload = function() {
        var url = String(reader.result || '');
        var comma = url.indexOf(',');
        resolve(comma < 0 ? '' : url.slice(comma + 1));
      };
      reader.onerror = function() { resolve(''); };
      reader.readAsDataURL(blob);
    });
  }
  function turnMessageIds(turn) {
    var ids = [];
    var own = chatgptMessageId(turn);
    if (own) ids.push(own);
    var holder = turn && turn.closest ? turn.closest('[data-chatgpt-search-message-ids]') : null;
    var listed = holder ? (holder.getAttribute('data-chatgpt-search-message-ids') || '').split(' ') : [];
    var dil = turn && turn.querySelectorAll ? turn.querySelectorAll('[data-dil-message-id]') : [];
    for (var d = 0; d < dil.length; d++) listed.push(dil[d].getAttribute('data-dil-message-id'));
    for (var i = 0; i < listed.length; i++) if (listed[i] && ids.indexOf(listed[i]) < 0) ids.push(listed[i]);
    return ids;
  }
  function sandboxLinks(markdown, maxCount) {
    var re = new RegExp(${JSON.stringify(CHATGPT_SANDBOX_PICTURE_RE.source)}, 'gi');
    var found = [];
    var seen = [];
    var m;
    while ((m = re.exec(markdown || '')) && found.length < maxCount) {
      if (seen.indexOf(m[1]) >= 0) continue;
      seen.push(m[1]);
      var before = markdown.slice(Math.max(0, m.index - 200), m.index);
      var label = /\\[([^\\[\\]\\n]*)\\]\\(\\s*<?$/.exec(before);
      found.push({ path: m[1], label: label ? label[1].replace(/[*_\`]/g, '').trim() : '' });
    }
    return found;
  }
  async function turnMarkdown(conversation, ids, token) {
    try {
      var res = await fetchWithin('/backend-api/conversation/' + conversation, { headers: { authorization: 'Bearer ' + token } });
      if (!res.ok) return '';
      var mapping = (await res.json()).mapping || {};
      var parts = [];
      for (var key in mapping) {
        var message = mapping[key] && mapping[key].message;
        if (!message || ids.indexOf(message.id) < 0 || !message.content || !message.author || message.author.role !== 'assistant') continue;
        var list = message.content.parts || [];
        for (var q = 0; q < list.length; q++) if (typeof list[q] === 'string') parts.push(list[q]);
      }
      return parts.join('\\n');
    } catch (e) {
      return '';
    }
  }
  async function readSandboxPictures(text, turn, maxCount, maxBytes) {
    var out = [];
    try {
      var links = sandboxLinks(text, maxCount);
      if (!links.length && !/\\.(?:gif|png|jpe?g|webp)(?!\\w)|GIF/i.test(text || '')) return out;
      var conversation = (location.pathname.split('/c/')[1] || '').split('/')[0];
      var ids = turnMessageIds(turn);
      if (!/^[0-9a-f-]{8,}$/i.test(conversation) || !ids.length) return out;
      var session = await (await fetchWithin('/api/auth/session')).json();
      var token = session && session.accessToken;
      if (!token) return out;
      if (!links.length) links = sandboxLinks(await turnMarkdown(conversation, ids, token), maxCount);
      for (var p = 0; p < links.length; p++) {
        var path = links[p].path;
        try { path = decodeURIComponent(path); } catch (e) {}
        for (var k = 0; k < ids.length; k++) {
          var link = null;
          try {
            var res = await fetchWithin('/backend-api/conversation/' + conversation + '/interpreter/download?message_id=' +
              encodeURIComponent(ids[k]) + '&sandbox_path=' + encodeURIComponent(path), { headers: { authorization: 'Bearer ' + token } });
            if (res.ok) link = (await res.json()).download_url || null;
          } catch (e) {}
          if (!link) continue;
          try {
            var file = await fetchWithin(link);
            if (!file.ok) break;
            var blob = await file.blob();
            if (!blob.size || blob.size > maxBytes) break;
            var width = 0;
            var height = 0;
            try {
              var bitmap = await createImageBitmap(blob);
              width = bitmap.width;
              height = bitmap.height;
              bitmap.close();
            } catch (e) {}
            var data = await readAsBase64(blob);
            if (data) out.push({ data: data, width: width, height: height, sandbox: links[p].path, label: links[p].label });
          } catch (e) {}
          break;
        }
      }
    } catch (e) {}
    return out;
  }

  function isPictureTurn(turn) {
    return !!turn && turn.matches(GALLERY_SEL);
  }
  function exchangeOf(turn) {
    return (turn && (turn.closest('[data-turn-key]') || turn.closest('article'))) || turn;
  }
  function textTurnOf(turn) {
    if (!isPictureTurn(turn)) return turn;
    var exchange = exchangeOf(turn);
    var texts = exchange ? exchange.querySelectorAll('[data-chatgpt-search-unit-key$=":assistant"], [data-message-author-role="assistant"]') : [];
    return texts.length ? texts[texts.length - 1] : null;
  }
  function turnPictures(turn) {
    var exchange = exchangeOf(turn);
    return exchange ? exchange.querySelectorAll(GALLERY_SEL + ' img') : [];
  }
  function picturesDone(turn) {
    var imgs = turnPictures(turn);
    if (!imgs.length || isGenerating()) return false;
    var exchange = exchangeOf(turn);
    if (exchange && exchange.querySelector('[data-talvt-turn-state="in_progress"]')) return false;
    for (var i = 0; i < imgs.length; i++) {
      if (!imgs[i].complete || !imgs[i].naturalWidth) return false;
    }
    return true;
  }

  function getAssistantTurns() {
    return document.querySelectorAll(${JSON.stringify(CHATGPT_ASSISTANT_TURN_SELECTOR)});
  }

  function getLatestAssistantTurn() {
    var turns = getAssistantTurns();
    return turns[turns.length - 1] || null;
  }

  function getTurnText(turn) {
    turn = textTurnOf(turn);
    if (!turn) return '';
    var bodies = turn.querySelectorAll('[data-markdown-copy="contents"]');
    var markdown = bodies.length
      ? bodies[bodies.length - 1]
      : turn.querySelector('.markdown.prose, .markdown, [class*="markdown"]');
    if (markdown && (markdown.innerText || '').trim()) {
      return (markdown.innerText || '').trim();
    }
    if (turn.hasAttribute('data-chatgpt-search-unit-key')) return '';
    return (turn.innerText || '').trim();
  }

  function redesignedCopyButton(turn) {
    var exchange = turn.closest('[data-turn-key]');
    if (!exchange || exchange.querySelector('[data-talvt-turn-state="in_progress"]')) return null;
    var btns = exchange.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (turn.contains(b)) continue;
      if (!(turn.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      if (b.closest(GALLERY_SEL)) continue;
      if (b.hasAttribute('aria-haspopup') || b.hasAttribute('aria-pressed')) return null;
      return b;
    }
    return null;
  }

  function findCopyButtonForTurn(turn) {
    turn = textTurnOf(turn);
    if (!turn) return null;
    if (turn.hasAttribute('data-chatgpt-search-unit-key')) return redesignedCopyButton(turn);

    var turnContainer = turn.closest('.agent-turn') || turn.closest('.group\\\\/turn-messages') || turn.parentElement.parentElement;
    var searchContext = turnContainer || document;

    var selectors = [
      'button[data-testid="copy-turn-action-button"]'
    ];

    for (var i = 0; i < selectors.length; i++) {
      var btns = searchContext.querySelectorAll(selectors[i]);
      if (btns && btns.length > 0) return btns[btns.length - 1];
    }
    return null;
  }

  function isGenerating() {
    return !!document.querySelector(${JSON.stringify(CHATGPT_STOP_SELECTOR)});
  }

  function turnId(turn) {
    return chatgptMessageId(turn);
  }

  function hasNewResponse() {
    var turns = getAssistantTurns();
    if (turns.length > baseline) return true;
    var latest = turns[turns.length - 1] || null;
    if (!latest) return false;
    var latestId = turnId(latest);
    if (seenId && latestId) return latestId !== seenId;
    return latest !== seenTurn;
  }

  function ownCopyButton(turn) {
    turn = textTurnOf(turn);
    if (!turn) return null;
    if (turn.hasAttribute('data-chatgpt-search-unit-key')) return redesignedCopyButton(turn);
    var container = turn.closest('.agent-turn') || turn.closest('.group\\\\/turn-messages') || turn;
    var btns = container.querySelectorAll('button[data-testid="copy-turn-action-button"]');
    return btns.length ? btns[btns.length - 1] : null;
  }

  var emptySince = null;
  function finishedEmpty() {
    var turn = getLatestAssistantTurn();
    if (!turn || getTurnText(turn)) { emptySince = null; return false; }
    if (isGenerating() || !ownCopyButton(turn)) { emptySince = null; return false; }
    if (emptySince === null) emptySince = Date.now();
    return Date.now() - emptySince >= EMPTY_SETTLE_MS;
  }

  await waitFor(hasNewResponse, 'new ChatGPT response', TIMEOUT, WAIT_MS);
  var pendingTitle = (document.title || '').trim();

  var textWaitStart = Date.now();
  var lastWorkAt = Date.now();
  while (true) {
    var latestTurn0 = getLatestAssistantTurn();
    if (getTurnText(latestTurn0) || finishedEmpty() || picturesDone(latestTurn0)) break;
    if (isGenerating()) lastWorkAt = Date.now();
    if (Date.now() - lastWorkAt > TIMEOUT || Date.now() - textWaitStart > TIMEOUT * 4) {
      throw new Error('Timeout waiting for: ChatGPT response text');
    }
    await sleep(WAIT_MS);
  }

  var stableText = '';
  var stableCount = 0;
  var lastChangeAt = null;
  var copyBtn = null;
  var cut = false;
  while (true) {
    var turn = getLatestAssistantTurn();
    var text = getTurnText(turn);
    copyBtn = findCopyButtonForTurn(turn);
    if (copyBtn && text) break;
    if (!text && finishedEmpty()) { copyBtn = ownCopyButton(turn); break; }
    if (!text && picturesDone(turn)) break;
    if (text !== stableText) {
      stableText = text;
      stableCount = 0;
      if (text) lastChangeAt = Date.now();
    } else if (text) {
      stableCount += 1;
    }
    var stalled = lastChangeAt !== null && Date.now() - lastChangeAt > STUCK_MS;
    if (stableText && stableCount >= STABLE_POLLS && (!isGenerating() || stalled)) { cut = isGenerating(); break; }
    if (lastChangeAt !== null && Date.now() - lastChangeAt > TIMEOUT) {
      if (stableText) { cut = isGenerating(); break; }
      throw new Error('ChatGPT automation timed out: response stopped updating');
    }
    await sleep(POLL_MS);
  }

  var latestTurn = getLatestAssistantTurn();
  if (!latestTurn) throw new Error('ChatGPT response block not found');

  if (!copyBtn) copyBtn = findCopyButtonForTurn(latestTurn);

  var answerText = getTurnText(latestTurn);
  var copiedText = copyBtn && textTurnOf(latestTurn) ? ((await interceptCopy(copyBtn)) || '').trim() : '';

  var images = [];
  if (turnPictures(latestTurn).length) {
    var loadDeadline = Date.now() + IMAGE_LOAD_MS;
    while (!picturesDone(latestTurn) && Date.now() < loadDeadline) await sleep(POLL_MS);
    images = await ${readImagesCall('turnPictures(latestTurn)')};
  }

  var finalAnswer = copiedText || answerText;
  var sandboxPictures = images.length < ${MAX_GENERATED_IMAGES}
    ? await readSandboxPictures(finalAnswer, latestTurn, ${MAX_GENERATED_IMAGES} - images.length, ${MAX_GENERATED_IMAGE_BYTES})
    : [];
  if (!finalAnswer && images.length === 0) throw new Error('ChatGPT response is empty');

  return { response: finalAnswer, title: (document.title || '').trim(), pendingTitle: pendingTitle, images: images, sandboxPictures: sandboxPictures, cut: cut };
}`;

const CHATGPT_TITLE_SUFFIX_RE = /\s*[-–—]\s*ChatGPT\s*$/i;
const CHATGPT_SITE_TITLES = new Set(['chatgpt', 'chatgpt.com']);

export function cleanChatgptTitle(rawTitle: string, placeholders: readonly string[] = []): string {
  const clean = (value: string): string => (value || '').trim().replace(CHATGPT_TITLE_SUFFIX_RE, '').trim();
  const title = clean(rawTitle);
  if (!title || CHATGPT_SITE_TITLES.has(title.toLowerCase())) return '';
  if (placeholders.some((placeholder) => placeholder && clean(placeholder) === title)) return '';
  return title;
}
