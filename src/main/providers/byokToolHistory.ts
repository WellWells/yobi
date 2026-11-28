import type { ByokChatMessage, ByokDialect, ByokPrompt, ByokToolCall } from './byokCore';
import { ByokFailure, isContextOverflowError } from './byokCore';

/**
 * Native tool calls in a BYOK conversation, independent of the wire format: when the calls of the
 * history can be echoed as they came, and the plain-text form they fall back to when they cannot.
 *
 * A reply's calls carry provider state that only the same provider and model may read back —
 * Anthropic's thinking blocks with their signatures, Gemini's `thought_signature` — and both
 * formats require every call to be answered by a result with its id in the very next message. A
 * key group can send consecutive requests of one run to different formats or models, so each
 * request checks the history against the key it is about to use, and when anything does not line
 * up, the whole history goes out as text: the action JSON as the assistant turn, the results as
 * user text. Flattening the whole history (not just the turns that do not fit) keeps the request
 * free of half-native turns, which neither format accepts.
 */

function hasToolParts(message: ByokChatMessage): boolean {
  return (message.toolCalls?.length ?? 0) > 0 || (message.toolResults?.length ?? 0) > 0 || message.native !== undefined;
}

function sameIds(calls: readonly ByokToolCall[], next: ByokChatMessage | undefined): boolean {
  const results = next?.role === 'user' ? next.toolResults ?? [] : [];
  if (results.length !== calls.length) return false;
  const ids = new Set(results.map((result) => result.id));
  return ids.size === calls.length && calls.every((call) => ids.has(call.id));
}

/**
 * Whether every native turn of the history can go out natively to `dialect`/`model`: each turn
 * with calls came from that format and model, and the next message answers exactly its call ids;
 * each message with results answers the turn just before it. A turn without calls kept as received
 * (reasoning to send back, `reasoningReply`) must also come from that format and model.
 */
export function nativeHistoryFits(messages: readonly ByokChatMessage[], dialect: ByokDialect, model: string): boolean {
  return messages.every((message, index) => {
    if (message.role === 'assistant' && (message.toolCalls?.length || message.native)) {
      const native = message.native;
      if (!native || native.dialect !== dialect || native.model !== model) return false;
      if (!message.toolCalls?.length) return true;
      return index === messages.length - 1 || sameIds(message.toolCalls, messages[index + 1]);
    }
    if (message.toolResults?.length) {
      const previous = messages[index - 1];
      return previous?.role === 'assistant' && (previous.toolCalls?.length ?? 0) > 0;
    }
    return true;
  });
}

function callAsText(call: ByokToolCall): string {
  return JSON.stringify({ action: call.name, ...call.input });
}

/** One message without its native parts: what a request that cannot echo them sends instead. */
function flatMessage(message: ByokChatMessage): ByokChatMessage {
  const images = message.images?.length ? { images: message.images } : {};
  if (message.role === 'assistant') {
    const text = message.content.trim() ? message.content : (message.toolCalls ?? []).map(callAsText).join('\n');
    return { role: 'assistant', content: text, ...images };
  }
  const parts = [...(message.toolResults ?? []).map((result) => result.content), message.content];
  return { role: 'user', content: parts.filter((part) => part.trim()).join('\n\n'), ...images };
}

export function flattenToolHistory(messages: readonly ByokChatMessage[]): ByokChatMessage[] {
  return messages.map(flatMessage);
}

/**
 * The messages one request sends to a key of `dialect`/`model`: as they are when nothing in them
 * is native, or the request offers tools and every native turn fits; otherwise all as text.
 */
export function historyFor(
  prompt: ByokPrompt, dialect: ByokDialect, model: string, toolsOffered: boolean,
): ByokPrompt {
  if (typeof prompt === 'string' || !prompt.some(hasToolParts)) return prompt;
  if (toolsOffered && nativeHistoryFits(prompt, dialect, model)) return prompt;
  return flattenToolHistory(prompt);
}

/**
 * Endpoints (completions URL + model) that answered a request with tools by refusing the tools.
 * Only in memory: a restart tries again, and an endpoint that gained tools support is used.
 */
const toolsUnsupported = new Set<string>();

function endpointKey(url: string, model: string | undefined): string {
  return `${url}\n${model ?? ''}`;
}

export function markToolsUnsupported(url: string, model: string | undefined): void {
  toolsUnsupported.add(endpointKey(url, model));
}

export function isToolsUnsupported(url: string, model: string | undefined): boolean {
  return toolsUnsupported.has(endpointKey(url, model));
}

export function clearToolsUnsupported(): void {
  toolsUnsupported.clear();
}

/** The words of an error that names the tools (`"tools" is not supported`). */
const TOOLS_WORDS = /\b(?:tools?|tool_choice|tool use|functions?|function_call(?:ing)?|function calling)\b/i;

/**
 * The words that make it a refusal of support, not a complaint about a value: "does not support
 * tools", "Function calling is not enabled", "Unknown parameter: 'tools'", OpenRouter's 404 "No
 * endpoints found that support tool use".
 */
const REFUSAL_WORDS = /not support|n't support|unsupported|found that support|unknown parameter|unrecognized|not enabled|not available|not allowed/i;

/**
 * Errors about our own conversation, not the endpoint's support: a call answered wrongly
 * (`messages[3]`, `tool_call_id`, `tool_use_id`, a `tool` message with no call before it) or a
 * signature left out (`thought_signature`). Remembering those as "no tools" would hide the bug for
 * the rest of the session; they fail as they are.
 */
const TRANSCRIPT_WORDS = /messages\[|tool_call_id|tool_use_id|tool_result|thought_signature|role 'tool'|role "tool"/i;

/** The statuses an endpoint refuses a field it does not take with (OpenRouter: 404). */
const REFUSAL_STATUSES = new Set([400, 404, 422]);

/**
 * An error that refuses the tools themselves, answering a request that carried them. Read by
 * status and short tokens, not by sentence; a size refusal (OpenAI's names "functions": "… 532 in
 * the functions. Please reduce the length of the messages or functions") goes to the window
 * step-down instead (`isContextOverflowError`).
 */
export function refusesTools(err: unknown): boolean {
  if (!(err instanceof ByokFailure) || err.status === undefined || !REFUSAL_STATUSES.has(err.status)) return false;
  if (isContextOverflowError(err) || TRANSCRIPT_WORDS.test(err.message)) return false;
  return TOOLS_WORDS.test(err.message) && REFUSAL_WORDS.test(err.message);
}
