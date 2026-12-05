import { parseConversationDoc, removeThreadMeta, writeThreadMeta } from './conversationDoc';
import type { ConversationHeadingAliases, ThreadMeta } from './conversationDoc';

const NO_ALIASES: ConversationHeadingAliases = {
  provider: new Set(), time: new Set(), prompt: new Set(), response: new Set(),
};

function threadMetaOf(raw: string): ThreadMeta {
  return parseConversationDoc(raw, NO_ALIASES).thread;
}

export function isConversationPinned(raw: string): boolean {
  return threadMetaOf(raw).pinned === true;
}

function withLineEndingsOf(original: string, next: string): string {
  return original.includes('\r\n') ? next.replace(/\r?\n/g, '\r\n') : next;
}

export function setConversationPinned(raw: string, pinned: boolean): string | null {
  const thread = threadMetaOf(raw);
  if ((thread.pinned === true) === pinned) return null;
  if (pinned) return withLineEndingsOf(raw, writeThreadMeta(raw, { ...thread, pinned: true }));
  const { pinned: _previous, ...rest } = thread;
  const onlyVersion = Object.keys(rest).every((key) => key === 'v');
  return withLineEndingsOf(raw, onlyVersion ? removeThreadMeta(raw) : writeThreadMeta(raw, rest));
}

export function keepPinState(current: string, thread: ThreadMeta): ThreadMeta {
  const { pinned: _stale, ...rest } = thread;
  return isConversationPinned(current) ? { ...rest, pinned: true } : rest;
}

export function withoutPin(raw: string): string {
  return setConversationPinned(raw, false) ?? raw;
}
