import type { MergeConflict } from './notionDiff';
import type { NotionCallError, NotionSearchHit } from './notionFetch';

export type NotionSyncError = NotionCallError | 'notPage' | 'invalid' | 'missing';

export interface NotionPendingChange {
  id: string;
  heading: string;
  before: string;
  after: string;
  localStart: number;
  localEnd: number;
  locked: boolean;
  conflict: boolean;
}

export interface NotionConflictView extends MergeConflict {
  key: string;
}

export interface NotionDocStatus {
  url: string;
  pending: NotionPendingChange[];
  conflicts: NotionConflictView[];
  titleChange: { from: string; to: string } | null;
  syncedAt: string | null;
  lastError: NotionCallError | null;
  connected: boolean;
  partial: boolean;
  unsynced: boolean;
}

export type NotionPullResult =
  | { ok: true; updated: number; conflicts: number }
  | { ok: false; reason: NotionSyncError };

export type NotionPushResult =
  | { ok: true; pushed: number; updated: number; conflicts: number; failed: NotionCallError | null; refreshed?: true }
  | { ok: false; reason: NotionSyncError };

export type NotionImportResult =
  | { ok: true; path: string; existing: boolean }
  | { ok: false; reason: NotionSyncError };

export type NotionSearchResult =
  | { ok: true; hits: NotionSearchHit[] }
  | { ok: false; reason: NotionSyncError };

export type NotionBrowseResult =
  | { ok: true; favorites: NotionSearchHit[]; recent: NotionSearchHit[]; next: string | null }
  | { ok: false; reason: NotionSyncError };
