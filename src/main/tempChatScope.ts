import { AsyncLocalStorage } from 'node:async_hooks';
import type { AgentRunState, TempChatResult } from '../shared/types';
import { currentWebCaller } from './webClient/webCaller';

export interface TempChat {
  raw: string;
  pending: TempChatResult | null;
  runs: Map<string, AgentRunState | null>;
}

const open = new Map<string, TempChat>();
const lastOpened = new Map<string, TempChat>();
const askedIn = new AsyncLocalStorage<{ chat: TempChat | null }>();

function whose(): string {
  return currentWebCaller()?.keyId ?? '';
}

export function currentTempChat(): TempChat | null {
  const asked = askedIn.getStore();
  return asked ? asked.chat : openTempChat();
}

export function openTempChat(): TempChat | null {
  return open.get(whose()) ?? null;
}

export function wasReplaced(chat: TempChat | null): boolean {
  return chat !== null && lastOpened.get(whose()) !== chat;
}

export function openNewTempChat(): void {
  const chat: TempChat = { raw: '', pending: null, runs: new Map() };
  open.set(whose(), chat);
  lastOpened.set(whose(), chat);
}

export function closeTempChat(): void {
  const chat = openTempChat();
  if (chat) Object.assign(chat, { raw: '', pending: null });
  open.delete(whose());
}

const awaitingFirst = new Set<string>();

export function madeForFirstQuestion(conversationPath: string): void {
  awaitingFirst.add(conversationPath);
}

export function asAskedNow<T>(work: () => T, conversationPath = ''): T {
  const isFirst = awaitingFirst.delete(conversationPath);
  return askedIn.getStore() ? work() : askedIn.run({ chat: isFirst ? null : openTempChat() }, work);
}

export function asRunWasAsked<T>(runId: string, work: () => T): T {
  const chat = openTempChat();
  return askedIn.run({ chat: chat?.runs.has(runId) ? chat : null }, work);
}
