import { randomUUID } from 'node:crypto';
import type { ByokChatMessage, ByokNativeReply, ByokToolCall, ByokToolResult } from '../../providers/byokClient';

export interface ByokTranscript {
  id: string;
  messages: ByokChatMessage[];
  baseChars: number;
  pending: ByokChatMessage[];
  heads?: readonly number[];
}

export interface NativeReply {
  toolCalls: readonly ByokToolCall[];
  native?: ByokNativeReply;
}

export function createByokTranscript(): ByokTranscript {
  return { id: randomUUID(), messages: [], baseChars: 0, pending: [] };
}

export function resetByokTranscript(transcript: ByokTranscript, baseChars: number): void {
  transcript.messages = [];
  transcript.pending = [];
  transcript.baseChars = baseChars;
  delete transcript.heads;
}

function resultChars(results: readonly ByokToolResult[] | undefined): number {
  return (results ?? []).reduce((sum, result) => sum + result.content.length, 0);
}

export function transcriptChars(
  transcript: ByokTranscript, next: string, nextResults: readonly ByokToolResult[] = [],
): number {
  const after = transcript.messages.slice(1)
    .reduce((sum, message) => sum + message.content.length + resultChars(message.toolResults), 0);
  return transcript.baseChars + after + next.length + resultChars(nextResults);
}

export function awaitingCalls(transcript: ByokTranscript): readonly ByokToolCall[] {
  const last = transcript.messages[transcript.messages.length - 1];
  return last?.role === 'assistant' ? last.toolCalls ?? [] : [];
}

function request(transcript: ByokTranscript): readonly ByokChatMessage[] {
  return [...transcript.messages, ...transcript.pending];
}

export function openTurn(
  transcript: ByokTranscript, content: string, results?: readonly ByokToolResult[],
): readonly ByokChatMessage[] {
  transcript.pending = [{ role: 'user', content, ...(results?.length ? { toolResults: results } : {}) }];
  return request(transcript);
}

const REJECTED_REPLY_MAX = 1_500;

export const REJECTED_CALL_NOT_RUN = 'ERROR: not run: this reply was rejected (the reason is in the first result).';

function boundToPrefix(reply: NativeReply | undefined): boolean {
  return reply?.native?.dialect === 'anthropic';
}

function assistantTurn(raw: string, reply: NativeReply | undefined, clip: boolean): ByokChatMessage {
  const content = clip ? raw.slice(0, REJECTED_REPLY_MAX) : raw;
  const native = reply?.native ? { native: reply.native } : {};
  if (!reply?.toolCalls.length) return { role: 'assistant', content, ...native };
  return { role: 'assistant', content, toolCalls: reply.toolCalls, ...native };
}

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

export function acceptReply(transcript: ByokTranscript, raw: string, reply?: NativeReply): void {
  const opening = transcript.pending[0];
  if (opening) {
    const before = boundToPrefix(reply) ? transcript.pending : [opening];
    transcript.messages.push(...before, assistantTurn(raw, reply, false));
  }
  transcript.pending = [];
}

export function dropPending(transcript: ByokTranscript): void {
  transcript.pending = [];
}
