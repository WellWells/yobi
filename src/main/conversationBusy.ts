import type { ConversationBusyReason } from '../shared/conversationMove';
import { conversationPathKey } from './conversationPaths';
import { learnConversationId } from './conversationIndex';

export type { ConversationBusyReason } from '../shared/conversationMove';

interface BusyHold {
  reason: ConversationBusyReason;
  owner?: string | undefined;
}

const holders = new Map<string, Map<symbol, BusyHold>>();

export function markConversationBusy(
  filePath: string | null | undefined,
  reason: ConversationBusyReason,
  owner?: string,
): () => void {
  if (!filePath) return () => {};
  learnConversationId(filePath);
  const key = conversationPathKey(filePath);
  const token = Symbol(reason);
  const entry = holders.get(key) ?? new Map<symbol, BusyHold>();
  entry.set(token, { reason, owner });
  holders.set(key, entry);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const current = holders.get(key);
    if (!current) return;
    current.delete(token);
    if (current.size === 0) holders.delete(key);
  };
}

export function conversationBusyReason(filePath: string): ConversationBusyReason | null {
  const entry = holders.get(conversationPathKey(filePath));
  if (!entry) return null;
  let latest: ConversationBusyReason | null = null;
  for (const hold of entry.values()) latest = hold.reason;
  return latest;
}

export function conversationHeldByOthers(filePath: string, owner?: string): boolean {
  const entry = holders.get(conversationPathKey(filePath));
  if (!entry) return false;
  for (const hold of entry.values()) {
    if (!owner || hold.owner !== owner) return true;
  }
  return false;
}

export async function whileConversationBusy<T>(
  filePath: string | null | undefined,
  reason: ConversationBusyReason,
  work: () => Promise<T>,
  owner?: string,
): Promise<T> {
  const release = markConversationBusy(filePath, reason, owner);
  try {
    return await work();
  } finally {
    release();
  }
}

export function busyUntilSettled<T>(
  filePath: string | null | undefined,
  reason: ConversationBusyReason,
  pending: Promise<T>,
  owner?: string,
): Promise<T> {
  const release = markConversationBusy(filePath, reason, owner);
  pending.then(release, release);
  return pending;
}
