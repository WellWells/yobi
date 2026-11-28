import {
  CHATGPT_ASSISTANT_TURN_SELECTOR, CHATGPT_IMAGE_GALLERY_SELECTOR, CHATGPT_MESSAGE_ID_JS, CHATGPT_STOP_SELECTOR,
} from './chatgptSendScript';
import { INJECTED_READ_IMAGES_JS, MAX_GENERATED_IMAGE_BYTES, MAX_GENERATED_IMAGES, readImagesCall } from './generatedImages';

/** A drawn picture can still be loading after the turn says it is done. */
const IMAGE_LOAD_MS = 60_000;
/** One request of a site-made file's download (its link, then its bytes). */
const SANDBOX_FETCH_MS = 30_000;

/**
 * A picture ChatGPT's code runner made, as the answer links it: `[Download GIF](sandbox:/mnt/data/x.gif)`
 * (nothing shows it in the page). Group 1 is the sandbox path. Only picture files: a document it
 * made is not a picture to show.
 */
export const CHATGPT_SANDBOX_PICTURE_RE = /sandbox:(\/mnt\/data\/[^\s"'`<>()[\]]+?\.(?:gif|png|jpe?g|webp))(?![\w.-])/gi;

/**
 * Waits for ChatGPT's answer and reads it back. Runs in the page via `executeJavaScript`, so
 * it needs `sleep`, `waitFor` and `interceptCopy` already in scope.
 *
 * Done means the turn's own copy control is up, or the text is stable while nothing is
 * generating. A new answer is detected by the last turn's identity, not by the turn count alone.
 */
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
  // Every id the turn's messages carry: the file belongs to one of them.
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
  // Each sandbox picture the markdown links: { path, label } (label: the link's own words, '' bare).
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
  // The turn's own markdown from the conversation: the current page renders a link
  // as a span with no address, and its copy button drops the address too.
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
  /*
   * The pictures the answer links as sandbox files, read the way the page's own download link
   * does: the conversation's interpreter download (with the session's bearer) hands a signed URL,
   * then the file. Each { data, width, height, sandbox }; none when a step fails. Never throws.
   */
  async function readSandboxPictures(text, turn, maxCount, maxBytes) {
    var out = [];
    try {
      var links = sandboxLinks(text, maxCount);
      // Without one in the words, only an answer that names a file at all is worth asking about.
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
  // The text message of a picture's exchange, or null when the pictures came without words.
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
  // Drawn and final: ChatGPT shows blurred previews while it is still drawing.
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

  // A turn can also hold a localized "ChatGPT said:" heading, so the body is read from the
  // message's own copy region, never from the whole turn.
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

  // Where the copy control has no marker, it is the first button after the answer inside the same
  // exchange ([data-turn-key]), and only if that button carries no ARIA menu/pressed state. Not
  // offered while the exchange is still answering: a copy taken then is a partial answer.
  function redesignedCopyButton(turn) {
    var exchange = turn.closest('[data-turn-key]');
    if (!exchange || exchange.querySelector('[data-talvt-turn-state="in_progress"]')) return null;
    var btns = exchange.querySelectorAll('button');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (turn.contains(b)) continue;
      if (!(turn.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)) continue;
      // A drawn picture's own buttons open or edit it; none of them copies the answer.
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

  /*
   * Node identity is the signal; the message id is used when the page carries one, because a
   * re-render can hand back an equivalent node for the same message. A drop with no new answer
   * leaves the newest turn exactly as it was, so this stays false and the read keeps waiting.
   */
  function hasNewResponse() {
    var turns = getAssistantTurns();
    if (turns.length > baseline) return true;
    var latest = turns[turns.length - 1] || null;
    if (!latest) return false;
    var latestId = turnId(latest);
    if (seenId && latestId) return latestId !== seenId;
    return latest !== seenTurn;
  }

  // The copy control inside THIS turn only: one found elsewhere would copy the previous answer.
  function ownCopyButton(turn) {
    turn = textTurnOf(turn);
    if (!turn) return null;
    if (turn.hasAttribute('data-chatgpt-search-unit-key')) return redesignedCopyButton(turn);
    var container = turn.closest('.agent-turn') || turn.closest('.group\\\\/turn-messages') || turn;
    var btns = container.querySelectorAll('button[data-testid="copy-turn-action-button"]');
    return btns.length ? btns[btns.length - 1] : null;
  }

  // A finished turn (own copy control up, nothing generating) that stays empty for
  // EMPTY_SETTLE_MS is read through its copy control instead of waiting out the timeout.
  var emptySince = null;
  function finishedEmpty() {
    var turn = getLatestAssistantTurn();
    if (!turn || getTurnText(turn)) { emptySince = null; return false; }
    if (isGenerating() || !ownCopyButton(turn)) { emptySince = null; return false; }
    if (emptySince === null) emptySince = Date.now();
    return Date.now() - emptySince >= EMPTY_SETTLE_MS;
  }

  await waitFor(hasNewResponse, 'new ChatGPT response', TIMEOUT, WAIT_MS);
  // ChatGPT names a new chat only after answering, so the title now is its placeholder, in
  // whatever language the page uses.
  var pendingTitle = (document.title || '').trim();

  // Thinking (a code run, a GIF built frame by frame, minutes before the first word) shows no
  // text for long: the limit counts from the last sign of work, up to four times it.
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
  // Stopped waiting while the page still generates (a stall, the timeout): what was read is part
  // of an answer, and the caller is told so.
  var cut = false;
  while (true) {
    var turn = getLatestAssistantTurn();
    var text = getTurnText(turn);
    copyBtn = findCopyButtonForTurn(turn);
    if (copyBtn && text) break;
    // Same escape as the wait above: without it this loop spins out the timeout instead.
    if (!text && finishedEmpty()) { copyBtn = ownCopyButton(turn); break; }
    // Pictures with no words: nothing to copy.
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

  // Words may finish before the pictures do; read those once they are final.
  var images = [];
  if (turnPictures(latestTurn).length) {
    var loadDeadline = Date.now() + IMAGE_LOAD_MS;
    while (!picturesDone(latestTurn) && Date.now() < loadDeadline) await sleep(POLL_MS);
    images = await ${readImagesCall('turnPictures(latestTurn)')};
  }

  var finalAnswer = copiedText || answerText;
  // Pictures its code runner made are links in the words, not images on the page.
  var sandboxPictures = images.length < ${MAX_GENERATED_IMAGES}
    ? await readSandboxPictures(finalAnswer, latestTurn, ${MAX_GENERATED_IMAGES} - images.length, ${MAX_GENERATED_IMAGE_BYTES})
    : [];
  if (!finalAnswer && images.length === 0) throw new Error('ChatGPT response is empty');

  return { response: finalAnswer, title: (document.title || '').trim(), pendingTitle: pendingTitle, images: images, sandboxPictures: sandboxPictures, cut: cut };
}`;

const CHATGPT_TITLE_SUFFIX_RE = /\s*[-–—]\s*ChatGPT\s*$/i;
/** The brand, not UI words: the placeholder of an unnamed chat comes from the page itself. */
const CHATGPT_SITE_TITLES = new Set(['chatgpt', 'chatgpt.com']);

/**
 * Trims the site name off a ChatGPT conversation title. `placeholders` are titles the page showed
 * for this chat before it was named (before the send, and when the answer appeared), in whatever
 * language the page uses; a title equal to one of them is not the chat's name. Kept outside the
 * injected script: a regex literal inside a template string loses its escapes.
 */
export function cleanChatgptTitle(rawTitle: string, placeholders: readonly string[] = []): string {
  const clean = (value: string): string => (value || '').trim().replace(CHATGPT_TITLE_SUFFIX_RE, '').trim();
  const title = clean(rawTitle);
  if (!title || CHATGPT_SITE_TITLES.has(title.toLowerCase())) return '';
  if (placeholders.some((placeholder) => placeholder && clean(placeholder) === title)) return '';
  return title;
}
