import type { NotionDocStatus, NotionPendingChange, NotionSyncError } from '../../../../shared/notion/notionSyncTypes';

export const NOTION_PULL_INTERVAL_MS = 120_000;

export const NOTION_FOCUS_PULL_GAP_MS = 30_000;

export type SyncLine =
  | { kind: 'busy' }
  | { kind: 'notConnected' }
  | { kind: 'unsynced' }
  | { kind: 'conflicts'; count: number }
  | { kind: 'locked'; count: number }
  | { kind: 'error'; error: NotionSyncError }
  | { kind: 'synced'; at: string | null };

export function sendableChanges(status: NotionDocStatus | null): NotionPendingChange[] {
  return status?.pending.filter((change) => !change.locked && !change.conflict) ?? [];
}

export function sendCount(status: NotionDocStatus | null): number {
  if (!status?.connected || status.unsynced) return 0;
  return sendableChanges(status).length + (status.titleChange ? 1 : 0);
}

export function syncLine(status: NotionDocStatus | null, busy: boolean): SyncLine | null {
  if (busy) return { kind: 'busy' };
  if (!status) return null;
  if (!status.connected) return { kind: 'notConnected' };
  if (status.conflicts.length > 0) return { kind: 'conflicts', count: status.conflicts.length };
  if (status.unsynced) return { kind: 'unsynced' };
  if (sendCount(status) > 0) return null;
  const locked = status.pending.filter((change) => change.locked).length;
  if (locked > 0) return { kind: 'locked', count: locked };
  if (status.lastError) return { kind: 'error', error: status.lastError };
  return { kind: 'synced', at: status.syncedAt };
}

export function canPull(state: { editing: boolean; busy: boolean; visible: boolean }): boolean {
  return state.visible && !state.editing && !state.busy;
}
