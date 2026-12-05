import { CLAUDE_ASSISTANT_TURN_SELECTOR } from './claudeSendScript';
import { CLAUDE_USAGE_LIMIT_JS } from './claudeUsageLimit';
import { CLAUDE_CONVERSATION_LEAF_JS } from './claudeArtifacts';

export const CLAUDE_BUSY = 'CLAUDE_BUSY';
export const CLAUDE_LEFT_CONVERSATION = 'CLAUDE_LEFT_CONVERSATION';

export const CLAUDE_TRANSCRIPT_ROW_SELECTOR = '[data-testid="transcript-row"]';
export const CLAUDE_COPY_SELECTOR = '[data-testid="action-bar-copy"]';
export const CLAUDE_MESSAGE_ACTIONS_SELECTOR = '[data-testid="message-actions"]';
export const CLAUDE_UNLABELED_ACTION_SELECTOR = 'button:not([data-testid]):not([aria-pressed])';
export const CLAUDE_REPLY_TEXT_SELECTOR = '[data-perf-reply-text]';
export const CLAUDE_OMITTED_SELECTOR = '[data-find-omitted], .sr-only';

export const CLAUDE_READ_JS = `async function claudeWaitAndRead(submitted, opts) {
  opts = opts || {};
  submitted = submitted || {};
  var seen = submitted.lastAssistant || null;
  var seenText = submitted.lastAssistantText || '';
  var TIMEOUT = opts.timeoutMs === undefined ? 300000 : opts.timeoutMs;
  var STUCK_MS = opts.stuckMs === undefined ? 120000 : opts.stuckMs;
  var QUIET_MS = opts.quietMs === undefined ? 3000 : opts.quietMs;
  var POLL_MS = opts.pollMs === undefined ? 250 : opts.pollMs;
  var WAIT_MS = opts.waitMs === undefined ? 300 : opts.waitMs;
  var SERVER_CHECK_MS = opts.serverCheckMs === undefined ? 5000 : opts.serverCheckMs;
  var ERROR_GRACE_MS = opts.errorGraceMs === undefined ? 60000 : opts.errorGraceMs;
  var conversation = submitted.conversation || '';

  function latestAssistant() {
    var all = document.querySelectorAll(${JSON.stringify(CLAUDE_ASSISTANT_TURN_SELECTOR)});
    return all[all.length - 1] || null;
  }
  function streaming(node) { return node ? node.getAttribute('data-is-streaming') : null; }
  function replyBlocks(node) {
    var all = node ? node.querySelectorAll(${JSON.stringify(CLAUDE_REPLY_TEXT_SELECTOR)}) : [];
    var blocks = [];
    for (var i = 0; i < all.length; i++) {
      var omitted = all[i].closest(${JSON.stringify(CLAUDE_OMITTED_SELECTOR)});
      if (!omitted || !node.contains(omitted)) blocks.push(all[i]);
    }
    return blocks;
  }
  function answerText(node) {
    var blocks = replyBlocks(node);
    var parts = [];
    for (var i = 0; i < blocks.length; i++) {
      var text = (blocks[i].innerText || '').trim();
      if (text) parts.push(text);
    }
    return parts.join('\\n\\n');
  }
  function following(node, el) {
    return !!(node.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
  }
  function copyButtonFor(node) {
    if (!node || !node.closest) return null;
    var row = node.closest(${JSON.stringify(CLAUDE_TRANSCRIPT_ROW_SELECTOR)}) || node;
    var buttons = row.querySelectorAll(${JSON.stringify(CLAUDE_COPY_SELECTOR)});
    for (var i = buttons.length - 1; i >= 0; i--) {
      if (following(node, buttons[i])) return buttons[i];
    }
    var bars = row.querySelectorAll(${JSON.stringify(CLAUDE_MESSAGE_ACTIONS_SELECTOR)});
    for (var j = bars.length - 1; j >= 0; j--) {
      if (!following(node, bars[j])) continue;
      var left = bars[j].querySelectorAll(${JSON.stringify(CLAUDE_UNLABELED_ACTION_SELECTOR)});
      return left.length === 1 ? left[0] : null;
    }
    return null;
  }
  function hasNewResponse() {
    var node = latestAssistant();
    if (!node || node === seen) return false;
    if (!seen) return true;
    return streaming(node) !== 'false' || (node.textContent || '') !== seenText;
  }
  ${CLAUDE_USAGE_LIMIT_JS}
  ${CLAUDE_CONVERSATION_LEAF_JS}

  function currentConversation() {
    var path = location.pathname.split('/');
    return path[1] === 'chat' ? (path[2] || '') : '';
  }
  function leftConversation() {
    var now = currentConversation();
    return !!conversation && !!now && now !== conversation;
  }
  function leftError() {
    return new Error(${JSON.stringify(`${CLAUDE_LEFT_CONVERSATION}: the Claude page moved to another conversation before the answer was read`)});
  }
  function busyError() {
    return new Error(${JSON.stringify(`${CLAUDE_BUSY}: Claude ended the answer with an error (over capacity)`)});
  }
  async function replyRecord() {
    var read = await claudeConversationLeaf(conversation);
    if (!read.ok || !read.leaf || read.leaf.sender !== 'assistant') return null;
    return { uuid: read.leaf.uuid, failed: read.leaf.stop_reason === 'error' };
  }

  await waitFor(function() { return leftConversation() || hasNewResponse(); }, 'new Claude response', TIMEOUT, WAIT_MS);
  if (leftConversation()) throw leftError();

  var started = Date.now();
  var lastText = null;
  var lastChangeAt = Date.now();
  var fresh = latestAssistant();
  var node = fresh;
  var copyBtn = null;
  var lastCheckAt = 0;
  var failedReply = '';
  var failedSince = 0;
  var cut = false;
  while (true) {
    if (leftConversation()) throw leftError();
    var latest = latestAssistant();
    if (latest && latest !== fresh && hasNewResponse()) fresh = latest;
    if (!fresh.isConnected) {
      if (claudeLimitShown()) throw claudeLimitError();
      if (latest && latest !== seen) fresh = latest;
    }
    node = fresh.isConnected ? fresh : null;
    var state = streaming(node);
    var text = answerText(node);
    if (text !== lastText) {
      lastText = text;
      lastChangeAt = Date.now();
    }
    copyBtn = copyButtonFor(node);
    if (!text && Date.now() - lastCheckAt >= SERVER_CHECK_MS) {
      lastCheckAt = Date.now();
      var record = await replyRecord();
      if (record && record.failed) {
        if (failedReply !== record.uuid) { failedReply = record.uuid; failedSince = Date.now(); }
        else if (Date.now() - failedSince >= ERROR_GRACE_MS) throw busyError();
      } else {
        failedReply = '';
      }
    }
    if (state === 'false' && copyBtn) break;
    var quietFor = Date.now() - lastChangeAt;
    if (state === 'false' && text && quietFor >= QUIET_MS) break;
    if (text && quietFor >= STUCK_MS) { cut = state === 'true'; break; }
    if (Date.now() - started > TIMEOUT) {
      if (text) { cut = state === 'true'; break; }
      throw new Error('Claude automation timed out: no answer text appeared');
    }
    await sleep(POLL_MS);
  }

  function hasToolOutput(target) {
    if (!target) return false;
    var rest = target.cloneNode(true);
    var drop = replyBlocks(rest);
    var chrome = rest.querySelectorAll(${JSON.stringify(`:scope > .sr-only, ${CLAUDE_MESSAGE_ACTIONS_SELECTOR}`)});
    for (var i = 0; i < chrome.length; i++) drop.push(chrome[i]);
    for (var j = 0; j < drop.length; j++) {
      if (drop[j].parentNode) drop[j].parentNode.removeChild(drop[j]);
    }
    return (rest.textContent || '').replace(/\\s+/g, '').length > 0;
  }

  var final = await replyRecord();
  if (final && final.failed) throw busyError();

  var answer = answerText(node);
  var copied = copyBtn ? ((await interceptCopy(copyBtn)) || '').trim() : '';
  var response = copied || answer;
  if (!response) throw new Error('Claude response is empty');
  return { response: response, title: (document.title || '').trim(), hasToolOutput: hasToolOutput(node), cut: cut };
}`;

const CLAUDE_TITLE_SUFFIX_RE = /\s*[-–—]\s*Claude\s*$/i;

export function cleanClaudeTitle(rawTitle: string, placeholder = ''): string {
  const clean = (value: string): string => (value || '').trim().replace(CLAUDE_TITLE_SUFFIX_RE, '').trim();
  const title = clean(rawTitle);
  if (!title || title.toLowerCase() === 'claude') return '';
  if (placeholder && title === clean(placeholder)) return '';
  return title;
}
