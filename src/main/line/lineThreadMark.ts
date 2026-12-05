import type { ParsedMessage } from './schema';

export interface ThreadRoot {
  thread: string;
  replies: number;
}

export const THREAD_ROOTS_SQL = "SELECT _messageId, _threadMid, _totalMessageCount FROM _squareThread WHERE _messageId<>''";

export function threadRootsOf(rows: readonly Record<string, unknown>[]): Map<string, ThreadRoot> {
  const roots = new Map<string, ThreadRoot>();
  for (const row of rows) {
    roots.set(String(row._messageId ?? ''), { thread: String(row._threadMid ?? ''), replies: Number(row._totalMessageCount) || 0 });
  }
  return roots;
}

export function markThreadRoot(msg: ParsedMessage, roots: ReadonlyMap<string, ThreadRoot>): ParsedMessage {
  const root = msg.id ? roots.get(msg.id) : undefined;
  if (!root) return msg;
  msg.thread_id = root.thread;
  if (root.replies > 0) msg.thread_replies = root.replies;
  return msg;
}
