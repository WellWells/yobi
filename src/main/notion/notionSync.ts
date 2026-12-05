import * as fs from 'node:fs/promises';
import { withConversationId } from '../../shared/conversationHistory';
import { isLockedNotionText, joinNotionBlocks, spaceNotionBlocks, splitNotionBlocks } from '../../shared/notion/notionBlocks';
import {
  carryConflicts, conflictKey, hunkInConflict, liveConflicts, uniqueConflicts, withTheirs,
} from '../../shared/notion/notionConflicts';
import {
  applyHunks, buildUpdate, conflictsWithoutBase, diffBlocks, mergeBlocks, rangesTouch,
  type BlockHunk, type MergeConflict,
} from '../../shared/notion/notionDiff';
import type { NotionCallError, NotionPage } from '../../shared/notion/notionFetch';
import { notionDocParts, titleText, writeNotionDoc, type NotionDocParts } from '../../shared/notion/notionDoc';
import type {
  NotionDocStatus,
  NotionPendingChange,
  NotionPullResult,
  NotionPushResult,
} from '../../shared/notion/notionSyncTypes';
import { writeFileAtomic } from '../atomicWrite';
import { withConversationFile } from '../chat/conversationStore';
import { whileConversationBusy } from '../conversationBusy';
import { Mutex } from '../flow/lanes';
import { newConversationId, recordConversationVersion } from '../history/conversationHistory';
import type { NotionApi } from './notionClient';
import { readNotionSync, updateNotionSync, type NotionSyncState } from './notionSyncStore';

type ApiFor = (server?: string) => NotionApi | null;

let apiFor: ApiFor = () => null;

export function configureNotionSync(deps: { apiFor: ApiFor }): void {
  apiFor = deps.apiFor;
}

export function notionApi(server?: string): NotionApi | null {
  return apiFor(server);
}

const blocksOf = (text: string): string[] => splitNotionBlocks(text).map((block) => block.text);

interface LoadedDoc {
  raw: string;
  parts: NotionDocParts;
  id: string | null;
  state: NotionSyncState;
  known: boolean;
}

function freshState(parts: NotionDocParts): NotionSyncState {
  return { v: 1, base: spaceNotionBlocks(parts.body), baseTitle: parts.title, baseEditedAt: '', syncedAt: '', conflicts: [] };
}

async function loadDoc(filePath: string): Promise<LoadedDoc | null> {
  const raw = await fs.readFile(filePath, 'utf-8').catch(() => null);
  const parts = raw === null ? null : notionDocParts(raw);
  if (!raw || !parts) return null;
  const id = parts.thread.id ?? null;
  const stored = id ? await readNotionSync(id) : null;
  return { raw, parts, id, state: stored ?? freshState(parts), known: stored !== null };
}

function ensureId(filePath: string): Promise<string | null> {
  return withConversationFile(filePath, async () => {
    const raw = await fs.readFile(filePath, 'utf-8').catch(() => null);
    if (!raw || !notionDocParts(raw)) return null;
    const versioned = withConversationId(raw, newConversationId);
    if (!versioned) return null;
    if (versioned.raw !== raw) await writeFileAtomic(filePath, versioned.raw);
    return versioned.id;
  });
}

function headingAbove(blocks: readonly string[], at: number): string {
  for (let i = at - 1; i >= 0; i -= 1) {
    const heading = /^#{1,6}\s+(.+?)(?:\s*\{[^}]*\})?\s*$/.exec(blocks[i] ?? '');
    if (heading) return heading[1] ?? '';
  }
  return '';
}

function hunkLocked(hunk: BlockHunk, base: readonly string[]): boolean {
  if ([...base.slice(hunk.start, hunk.end), ...hunk.next].some(isLockedNotionText)) return true;
  const update = buildUpdate(base, hunk);
  return update !== null && (isLockedNotionText(update.old_str) || isLockedNotionText(update.new_str));
}

const docLocks = new Map<string, Mutex>();

function exclusive<T>(filePath: string, task: () => Promise<T>): Promise<T> {
  const key = filePath.toLowerCase();
  let lock = docLocks.get(key);
  if (!lock) {
    lock = new Mutex();
    docLocks.set(key, lock);
  }
  return whileConversationBusy(filePath, 'notion', () => lock.runExclusive(task));
}

export async function notionDocStatus(filePath: string): Promise<NotionDocStatus | null> {
  const doc = await loadDoc(filePath);
  if (!doc) return null;
  const base = blocksOf(doc.state.base);
  const local = blocksOf(doc.parts.body);
  const conflicts = liveConflicts(doc.state.conflicts, local, base);
  let shift = 0;
  const pending: NotionPendingChange[] = diffBlocks(base, local).map((hunk) => {
    const localStart = hunk.start + shift;
    shift += hunk.next.length - (hunk.end - hunk.start);
    return {
      id: hunk.id,
      heading: headingAbove(base, hunk.start),
      before: base.slice(hunk.start, hunk.end).join('\n'),
      after: hunk.next.join('\n'),
      localStart,
      localEnd: localStart + hunk.next.length,
      locked: hunkLocked(hunk, base),
      conflict: hunkInConflict(hunk, conflicts),
    };
  });
  const titleChanged = doc.known && doc.parts.title !== titleText(doc.state.baseTitle);
  return {
    url: doc.parts.thread.notion.url,
    pending,
    conflicts: conflicts.map((conflict) => ({ ...conflict, key: conflictKey(conflict) })),
    titleChange: titleChanged ? { from: doc.state.baseTitle, to: doc.parts.title } : null,
    syncedAt: doc.state.syncedAt || null,
    lastError: doc.state.lastError?.kind ?? null,
    connected: apiFor(doc.parts.thread.notion.server) !== null,
    partial: doc.state.partial === true,
    unsynced: !doc.known,
  };
}

async function recordError(id: string | null, kind: NotionCallError): Promise<void> {
  if (!id) return;
  await updateNotionSync(id, (state) => (state ? { ...state, lastError: { kind, at: new Date().toISOString() } } : state));
}

function normalised(blocks: readonly string[]): string {
  return blocks.join('\n').replace(/^(\t*)[*+] /gm, '$1- ');
}

interface MergeInput {
  id: string;
  base: string[] | null;
  baseTitle: string;
  conflictBase: string[];
  conflicts: MergeConflict[];
  remote: NotionPage;
  pushed: ReadonlyArray<{ start: number; end: number }>;
}

async function mergeRemote(filePath: string, input: MergeInput): Promise<{ updated: number; conflicts: number } | null> {
  return withConversationFile(filePath, async () => {
    const raw = await fs.readFile(filePath, 'utf-8').catch(() => null);
    const parts = raw === null ? null : notionDocParts(raw);
    if (!raw || !parts) return null;
    const local = input.base && spacingOnly(parts.body, input.base) ? [...input.base] : blocksOf(parts.body);
    const remoteBlocks = blocksOf(input.remote.body);

    let merged: string[];
    let conflicts: MergeConflict[];
    let updated = 0;
    let title = parts.title;
    if (input.base === null) {
      merged = local;
      conflicts = conflictsWithoutBase(local, remoteBlocks);
    } else {
      const base = input.base;
      const result = mergeBlocks(base, local, remoteBlocks);
      merged = result.merged;
      conflicts = uniqueConflicts([
        ...carryConflicts(input.conflicts, input.conflictBase, remoteBlocks, merged),
        ...result.conflicts,
      ]);
      updated = result.remoteSpans.filter((span) => !input.pushed.some((range) => rangesTouch(span, range))
        || normalised(span.next) !== normalised(base.slice(span.start, span.end))).length;
      if (parts.title === titleText(input.baseTitle)) title = input.remote.title;
    }

    const body = joinNotionBlocks(merged);
    const now = new Date().toISOString();
    const titleMoved = titleText(title) !== parts.title;
    if (body !== parts.body || titleMoved) {
      await recordConversationVersion(input.id, raw, 'notion');
      const next = writeNotionDoc(raw, {
        body, title, at: now, notion: { url: input.remote.url, ...(input.remote.icon ? { icon: input.remote.icon } : {}) },
      });
      if (next !== null) await writeFileAtomic(filePath, next);
    }
    await updateNotionSync(input.id, () => ({
      v: 1,
      base: input.remote.body,
      baseTitle: input.remote.title,
      baseEditedAt: input.remote.editedAt,
      syncedAt: now,
      conflicts,
      ...(input.remote.partial ? { partial: true } : {}),
    }));
    return { updated: updated + (titleMoved ? 1 : 0), conflicts: conflicts.length };
  });
}

function unchangedSinceBase(doc: LoadedDoc, remote: NotionPage): boolean {
  return remote.editedAt === doc.state.baseEditedAt && remote.body === doc.state.base;
}

function spacingOnly(body: string, base: readonly string[]): boolean {
  const squeeze = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\n{2,}/g, '\n').trim();
  const page = joinNotionBlocks(base);
  return body !== page && squeeze(body) === squeeze(page);
}

function mergeInputFor(doc: LoadedDoc, id: string, remote: NotionPage): MergeInput {
  const base = blocksOf(doc.state.base);
  return {
    id,
    base: doc.known ? base : null,
    baseTitle: doc.state.baseTitle,
    conflictBase: base,
    conflicts: doc.state.conflicts,
    remote,
    pushed: [],
  };
}

export function pullNotionDoc(filePath: string): Promise<NotionPullResult> {
  return exclusive(filePath, async (): Promise<NotionPullResult> => {
    const doc = await loadDoc(filePath);
    if (!doc) return { ok: false, reason: 'missing' };
    const api = apiFor(doc.parts.thread.notion.server);
    if (!api) return { ok: false, reason: 'notConnected' };
    const remote = await api.fetch(doc.parts.thread.notion.page);
    if ('error' in remote) {
      if (remote.error !== 'notPage') await recordError(doc.id, remote.error);
      return { ok: false, reason: remote.error };
    }
    if (doc.known && doc.id && unchangedSinceBase(doc, remote) && !spacingOnly(doc.parts.body, blocksOf(doc.state.base))) {
      await updateNotionSync(doc.id, (state) => (state ? { ...state, syncedAt: new Date().toISOString(), lastError: undefined } : state));
      return { ok: true, updated: 0, conflicts: 0 };
    }
    const id = doc.id ?? await ensureId(filePath);
    if (!id) return { ok: false, reason: 'missing' };
    const merged = await mergeRemote(filePath, mergeInputFor(doc, id, remote));
    return merged ? { ok: true, ...merged } : { ok: false, reason: 'missing' };
  });
}

export function pushNotionDoc(filePath: string, ids: readonly string[], title: string | null): Promise<NotionPushResult> {
  return exclusive(filePath, async (): Promise<NotionPushResult> => {
    const doc = await loadDoc(filePath);
    if (!doc) return { ok: false, reason: 'missing' };
    const api = apiFor(doc.parts.thread.notion.server);
    if (!api) return { ok: false, reason: 'notConnected' };
    const page = doc.parts.thread.notion.page;

    const before = await api.fetch(page);
    if ('error' in before) {
      if (before.error !== 'notPage') await recordError(doc.id, before.error);
      return { ok: false, reason: before.error };
    }
    if (!doc.known || !doc.id || !unchangedSinceBase(doc, before)) {
      const id = doc.id ?? await ensureId(filePath);
      if (!id) return { ok: false, reason: 'missing' };
      const merged = await mergeRemote(filePath, mergeInputFor(doc, id, before));
      if (!merged) return { ok: false, reason: 'missing' };
      return { ok: true, pushed: 0, updated: merged.updated, conflicts: merged.conflicts, failed: null, refreshed: true };
    }
    const id = doc.id;

    const base = blocksOf(before.body);
    const local = blocksOf(doc.parts.body);
    const wanted = new Set(ids);
    const conflicts = liveConflicts(doc.state.conflicts, local, base);
    const hunks = diffBlocks(base, local)
      .filter((hunk) => wanted.has(hunk.id) && !hunkLocked(hunk, base) && !hunkInConflict(hunk, conflicts));

    let current = [...base];
    const sent: BlockHunk[] = [];
    let failed: NotionCallError | null = null;
    let queued = false;
    for (const hunk of [...hunks].reverse()) {
      const update = buildUpdate(current, hunk);
      if (update && (isLockedNotionText(update.old_str) || isLockedNotionText(update.new_str))) continue;
      let result = update ? await api.update(page, update) : await api.insert(page, joinNotionBlocks(hunk.next));
      if (!result.ok && result.error === 'ambiguous' && update) {
        const wider = buildUpdate(current, hunk, 2);
        if (wider && !isLockedNotionText(wider.old_str)) result = await api.update(page, wider);
      }
      if (result.ok && result.queued) {
        queued = true;
        break;
      }
      if (result.ok) {
        current = applyHunks(current, [hunk]);
        sent.push(hunk);
        continue;
      }
      failed = result.error;
      if (result.error === 'noMatch' || result.error === 'ambiguous') continue;
      break;
    }

    let baseTitle = doc.state.baseTitle;
    const titleToSend = title !== null && title === doc.parts.title && title !== titleText(baseTitle) ? title : null;
    if (titleToSend && !failed && !queued) {
      const result = await api.setTitle(page, titleToSend);
      if (result.ok && !result.queued) baseTitle = titleToSend;
      else if (!result.ok) failed = result.error;
    }

    let offset = 0;
    const pushed = [...sent].sort((x, y) => x.start - y.start).map((hunk) => {
      const start = hunk.start + offset;
      offset += hunk.next.length - (hunk.end - hunk.start);
      return { start, end: start + hunk.next.length };
    });

    const after = queued ? null : await api.fetch(page);
    if (after && !('error' in after)) {
      const merged = await mergeRemote(filePath, {
        id, base: current, baseTitle, conflictBase: base, conflicts: doc.state.conflicts, remote: after, pushed,
      });
      if (!merged) return { ok: false, reason: 'missing' };
      if (failed) await recordError(id, failed);
      return { ok: true, pushed: sent.length, updated: merged.updated, conflicts: merged.conflicts, failed };
    }
    await updateNotionSync(id, (state) => ({
      ...(state ?? freshState(doc.parts)),
      base: joinNotionBlocks(current),
      baseTitle,
      ...(failed ? { lastError: { kind: failed, at: new Date().toISOString() } } : { lastError: undefined }),
    }));
    return { ok: true, pushed: sent.length, updated: 0, conflicts: 0, failed };
  });
}

export function revertNotionChange(filePath: string, changeId: string): Promise<boolean> {
  return exclusive(filePath, () => withConversationFile(filePath, async () => {
    const doc = await loadDoc(filePath);
    if (!doc?.id) return false;
    const base = blocksOf(doc.state.base);
    const local = blocksOf(doc.parts.body);
    let offset = 0;
    for (const hunk of diffBlocks(base, local)) {
      const at = hunk.start + offset;
      if (hunk.id === changeId) {
        const next = [...local.slice(0, at), ...base.slice(hunk.start, hunk.end), ...local.slice(at + hunk.next.length)];
        const written = writeNotionDoc(doc.raw, { body: joinNotionBlocks(next), at: new Date().toISOString() });
        if (written === null) return false;
        await recordConversationVersion(doc.id, doc.raw, 'edit');
        await writeFileAtomic(filePath, written);
        return true;
      }
      offset += hunk.next.length - (hunk.end - hunk.start);
    }
    return false;
  }));
}

export function resolveNotionConflict(filePath: string, key: string, choice: 'mine' | 'theirs'): Promise<boolean> {
  return exclusive(filePath, () => withConversationFile(filePath, async () => {
    const doc = await loadDoc(filePath);
    if (!doc?.id) return false;
    const local = blocksOf(doc.parts.body);
    const conflicts = liveConflicts(doc.state.conflicts, local, blocksOf(doc.state.base));
    const conflict = conflicts.find((candidate) => conflictKey(candidate) === key);
    if (!conflict) return false;
    if (choice === 'theirs') {
      const next = withTheirs(local, conflict);
      if (!next) return false;
      const written = writeNotionDoc(doc.raw, { body: joinNotionBlocks(next), at: new Date().toISOString() });
      if (written === null) return false;
      await recordConversationVersion(doc.id, doc.raw, 'edit');
      await writeFileAtomic(filePath, written);
    }
    const rest = conflicts.filter((candidate) => candidate !== conflict);
    await updateNotionSync(doc.id, (state) => (state ? { ...state, conflicts: rest } : state));
    return true;
  }));
}
