import { isThreadMarkerBare, parseConversationDoc, removeThreadMeta, writeThreadMeta } from './conversationDoc';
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
  const unpinned = writeThreadMeta(raw, rest);
  return withLineEndingsOf(raw, isThreadMarkerBare(unpinned) ? removeThreadMeta(raw) : unpinned);
}

export function withoutPin(raw: string): string {
  return setConversationPinned(raw, false) ?? raw;
}
