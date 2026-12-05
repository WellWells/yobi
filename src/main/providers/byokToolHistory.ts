import type { ByokChatMessage, ByokDialect, ByokPrompt, ByokToolCall } from './byokCore';
import { ByokFailure, isContextOverflowError } from './byokCore';

function hasToolParts(message: ByokChatMessage): boolean {
  return (message.toolCalls?.length ?? 0) > 0 || (message.toolResults?.length ?? 0) > 0 || message.native !== undefined;
}

function sameIds(calls: readonly ByokToolCall[], next: ByokChatMessage | undefined): boolean {
  const results = next?.role === 'user' ? next.toolResults ?? [] : [];
  if (results.length !== calls.length) return false;
  const ids = new Set(results.map((result) => result.id));
  return ids.size === calls.length && calls.every((call) => ids.has(call.id));
}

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

export function historyFor(
  prompt: ByokPrompt, dialect: ByokDialect, model: string, toolsOffered: boolean,
): ByokPrompt {
  if (typeof prompt === 'string' || !prompt.some(hasToolParts)) return prompt;
  if (toolsOffered && nativeHistoryFits(prompt, dialect, model)) return prompt;
  return flattenToolHistory(prompt);
}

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

const TOOLS_WORDS = /\b(?:tools?|tool_choice|tool use|functions?|function_call(?:ing)?|function calling)\b/i;

const REFUSAL_WORDS = /not support|n't support|unsupported|found that support|unknown parameter|unrecognized|not enabled|not available|not allowed/i;

const TRANSCRIPT_WORDS = /messages\[|tool_call_id|tool_use_id|tool_result|thought_signature|role 'tool'|role "tool"/i;

const REFUSAL_STATUSES = new Set([400, 404, 422]);

export function refusesTools(err: unknown): boolean {
  if (!(err instanceof ByokFailure) || err.status === undefined || !REFUSAL_STATUSES.has(err.status)) return false;
  if (isContextOverflowError(err) || TRANSCRIPT_WORDS.test(err.message)) return false;
  return TOOLS_WORDS.test(err.message) && REFUSAL_WORDS.test(err.message);
}
