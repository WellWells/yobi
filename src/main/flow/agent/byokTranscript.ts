import { randomUUID } from 'node:crypto';
import type { ByokChatMessage, ByokNativeReply, ByokToolCall, ByokToolResult } from '../../providers/byokClient';

/**
 * A BYOK run's conversation. An API key has no thread of its own, so the run keeps one here and
 * sends all of it every turn — the way a browser provider's own thread already holds every earlier
 * turn. The first message is the full turn prompt; after it come the model's replies and the
 * deltas, so an observation stays in view instead of falling out of a fixed window of steps.
 *
 * With native tool calls a reply keeps its calls and the provider's own form of it (`native`), and
 * the next delta answers every call id with its own result. The wire layer echoes them when the
 * key that serves a request can read them, and sends the whole history as text when it cannot
 * (`byokToolHistory.ts`).
 */
export interface ByokTranscript {
  /**
   * A random id for this conversation, sent as the cache-routing key the provider takes
   * (`byokCacheHints.ts`) so every turn lands on the cache the previous one wrote. Kept across a
   * rebuild: the key only routes, the cache itself still matches on the prefix.
   */
  id: string;
  messages: ByokChatMessage[];
  /**
   * What the steps rendered inside the first message cost. They are observations too, so they
   * count against the same budget as everything after the first message.
   */
  baseChars: number;
  /**
   * This request's opening message, then any rejected reply and the repair that answered it.
   * Committed only when a reply passes, and then without the rejected pairs: a mistake left in
   * the conversation is one every later turn reads, and pays for. A reply whose reasoning is
   * bound to the messages before it keeps them (`acceptReply`).
   */
  pending: ByokChatMessage[];
  /**
   * How many leading characters of the first message other runs open with too (the rules and the
   * tool catalog, `turnPromptHeadLength`), sent as `ByokCallOptions.cacheHead`. Set each time the
   * conversation starts over, from the prompt it starts with.
   */
  head?: number;
}

/**
 * A reply's native calls and the provider's own form of it, as `runByokCompletion` returns them.
 * `toolCalls` may be empty when `native` is a text reply's reasoning the endpoint wants back.
 */
export interface NativeReply {
  toolCalls: readonly ByokToolCall[];
  native?: ByokNativeReply;
}

export function createByokTranscript(): ByokTranscript {
  return { id: randomUUID(), messages: [], baseChars: 0, pending: [] };
}

/** Starts the conversation over; the next request sends the full prompt. */
export function resetByokTranscript(transcript: ByokTranscript, baseChars: number): void {
  transcript.messages = [];
  transcript.pending = [];
  transcript.baseChars = baseChars;
  delete transcript.head;
}

function resultChars(results: readonly ByokToolResult[] | undefined): number {
  return (results ?? []).reduce((sum, result) => sum + result.content.length, 0);
}

/**
 * The observation characters a request would carry if `next` (and the call results opening it)
 * were sent as the next message. An assistant turn counts its text, which for native calls is the
 * action written out: the calls' arguments are in it once.
 */
export function transcriptChars(
  transcript: ByokTranscript, next: string, nextResults: readonly ByokToolResult[] = [],
): number {
  const after = transcript.messages.slice(1)
    .reduce((sum, message) => sum + message.content.length + resultChars(message.toolResults), 0);
  return transcript.baseChars + after + next.length + resultChars(nextResults);
}

/**
 * The calls of the last committed reply, in the model's order: the ids the next delta's results
 * must answer, one each. Empty when that reply made none (or nothing is committed yet).
 */
export function awaitingCalls(transcript: ByokTranscript): readonly ByokToolCall[] {
  const last = transcript.messages[transcript.messages.length - 1];
  return last?.role === 'assistant' ? last.toolCalls ?? [] : [];
}

function request(transcript: ByokTranscript): readonly ByokChatMessage[] {
  return [...transcript.messages, ...transcript.pending];
}

/**
 * Opens a request with the user's next message and returns the conversation to send. `results`
 * answer the last reply's calls (`awaitingCalls`) and go before the text.
 */
export function openTurn(
  transcript: ByokTranscript, content: string, results?: readonly ByokToolResult[],
): readonly ByokChatMessage[] {
  transcript.pending = [{ role: 'user', content, ...(results?.length ? { toolResults: results } : {}) }];
  return request(transcript);
}

/** As much of a rejected reply as the full-prompt repair (`buildRepairPrompt`) ever quoted. */
const REJECTED_REPLY_MAX = 1_500;

/** The result of every call of a rejected reply after the first, which carries the reason. */
export const REJECTED_CALL_NOT_RUN = 'ERROR: not run: this reply was rejected (the reason is in the first result).';

/**
 * Whether a reply's provider state is bound to every message sent before it: Anthropic signs each
 * thinking block with the conversation that produced it, and a later request that replays the
 * block after a different history is a 400 ("bound to a different conversation"). The
 * OpenAI-compatible forms (Gemini's thought signature, DeepSeek's reasoning) read back without it.
 */
function boundToPrefix(reply: NativeReply | undefined): boolean {
  return reply?.native?.dialect === 'anthropic';
}

function assistantTurn(raw: string, reply: NativeReply | undefined, clip: boolean): ByokChatMessage {
  const content = clip ? raw.slice(0, REJECTED_REPLY_MAX) : raw;
  const native = reply?.native ? { native: reply.native } : {};
  if (!reply?.toolCalls.length) return { role: 'assistant', content, ...native };
  return { role: 'assistant', content, toolCalls: reply.toolCalls, ...native };
}

/**
 * Puts a rejected reply and its repair after the open request's message, and returns what to send
 * next. Only the latest rejection rides along, clipped — a long prose answer re-sent whole, and
 * once more per attempt, would make a repair the largest request of the run.
 *
 * A reply with native calls is kept whole instead (a call without its result is invalid on both
 * wire formats, and Anthropic's thinking must come back unchanged): the repair answers every call,
 * the reason on the first and `REJECTED_CALL_NOT_RUN` on the rest, all as errors. Only the text
 * form (what a key that cannot echo the calls reads) is clipped. A rejected reply bound to the
 * messages it was produced after (`boundToPrefix`) keeps the earlier rejected pair too.
 */
export function rejectReply(
  transcript: ByokTranscript, raw: string, repair: string, reply?: NativeReply,
): readonly ByokChatMessage[] {
  const calls = reply?.toolCalls ?? [];
  const answer: ByokChatMessage = calls.length
    ? {
      role: 'user',
      content: '',
      toolResults: calls.map((call, index) => ({
        id: call.id, content: index === 0 ? repair : REJECTED_CALL_NOT_RUN, isError: true,
      })),
    }
    : { role: 'user', content: repair };
  const before = boundToPrefix(reply) ? transcript.pending : transcript.pending.slice(0, 1);
  transcript.pending = [...before, assistantTurn(raw, reply, true), answer];
  return request(transcript);
}

/**
 * Commits the open request's first message and the reply that passed. The rejected pair before it
 * leaves — unless the reply is bound to the messages it was produced after (`boundToPrefix`): then
 * they stay, exactly as sent, so the history only grows.
 */
export function acceptReply(transcript: ByokTranscript, raw: string, reply?: NativeReply): void {
  const opening = transcript.pending[0];
  if (opening) {
    const before = boundToPrefix(reply) ? transcript.pending : [opening];
    transcript.messages.push(...before, assistantTurn(raw, reply, false));
  }
  transcript.pending = [];
}

/** Every reply was rejected: the conversation stays as it was before the request. */
export function dropPending(transcript: ByokTranscript): void {
  transcript.pending = [];
}
