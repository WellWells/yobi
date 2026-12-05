import * as fs from 'node:fs/promises';
import { constants as fsConstants, existsSync } from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isConversationId, threadOf } from '../shared/conversationHistory';
import { TRASH_RETENTION_DAYS } from '../shared/conversationTrash';
import type { TrashBusyFile, TrashedConversation, TrashResult } from '../shared/types';
import { writeFileAtomic } from './atomicWrite';
import type { ConversationBusyReason } from '../shared/conversationMove';
import { conversationBusyReason } from './conversationBusy';
import { busyReasonReader } from './conversationBusyCheck';
import { conversationTrashDir } from './conversationTrashPaths';
import { buildSafeFileNameFromTitle, getOutputDir, getUniquePath } from './files';
import { cancelAwaitingRunsIn } from './flow/agent/agentRunStore';
import { Mutex } from './flow/lanes';
import { deleteConversationFiles, forgetOrphanedConversations } from './history/conversationHistory';

export { TRASH_DIR_NAME, conversationTrashDir } from './conversationTrashPaths';
export { TRASH_RETENTION_DAYS };

const DAY_MS = 24 * 60 * 60_000;
const INDEX_FILE = 'index.json';
const TRASH_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const FIRST_LINE_H1 = /^#\s+(.+)$/;

interface TrashEntry {
  trashId: string;
  originalRelativePath: string;
  title: string;
  deletedAt: string;
  threadId?: string;
}

const lock = new Mutex();

function indexPath(): string {
  return path.join(conversationTrashDir(), INDEX_FILE);
}

export function isTrashId(value: unknown): value is string {
  return typeof value === 'string' && TRASH_ID_RE.test(value);
}

function storedPath(trashId: string): string {
  if (!isTrashId(trashId)) throw new Error('Invalid trash id');
  return path.join(conversationTrashDir(), `${trashId}.md`);
}

function errorCode(err: unknown): string | undefined {
  return (err as NodeJS.ErrnoException | null)?.code;
}

function parseEntry(value: unknown): TrashEntry | null {
  if (!value || typeof value !== 'object') return null;
  const entry = value as Record<string, unknown>;
  if (!isTrashId(entry.trashId) || typeof entry.originalRelativePath !== 'string' || typeof entry.title !== 'string'
    || typeof entry.deletedAt !== 'string' || Number.isNaN(Date.parse(entry.deletedAt))) return null;
  return {
    trashId: entry.trashId,
    originalRelativePath: entry.originalRelativePath,
    title: entry.title,
    deletedAt: entry.deletedAt,
    ...(isConversationId(entry.threadId) ? { threadId: entry.threadId } : {}),
  };
}

async function readIndex(): Promise<TrashEntry[]> {
  let raw: string;
  try {
    raw = await fs.readFile(indexPath(), 'utf-8');
  } catch (err: unknown) {
    if (errorCode(err) === 'ENOENT') return [];
    throw err;
  }
  const parsed = JSON.parse(raw) as { v?: unknown; items?: unknown } | null;
  if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.items)) throw new Error('Unreadable trash index');
  return parsed.items.map(parseEntry).filter((entry): entry is TrashEntry => entry !== null);
}

async function writeIndex(entries: readonly TrashEntry[]): Promise<void> {
  await fs.mkdir(conversationTrashDir(), { recursive: true });
  await writeFileAtomic(indexPath(), `${JSON.stringify({ v: 1, items: entries }, null, 2)}\n`);
}

async function moveFile(from: string, to: string): Promise<void> {
  try {
    await fs.rename(from, to);
    return;
  } catch (err: unknown) {
    if (errorCode(err) !== 'EXDEV') throw err;
  }
  await fs.copyFile(from, to, fsConstants.COPYFILE_EXCL);
  try {
    await fs.unlink(from);
  } catch (err: unknown) {
    await fs.rm(to, { force: true }).catch(() => undefined);
    throw err;
  }
}

function titleOf(raw: string | null, fileName: string): string {
  const firstLine = raw?.replace(/^﻿/, '').split(/\r?\n/, 1)[0]?.trim() ?? '';
  return FIRST_LINE_H1.exec(firstLine)?.[1]?.trim() || fileName.replace(/\.md$/i, '');
}

function expiresAt(entry: TrashEntry): number {
  return Date.parse(entry.deletedAt) + TRASH_RETENTION_DAYS * DAY_MS;
}

function isPlainSegment(segment: string): boolean {
  return segment !== '.' && segment !== '..' && !segment.includes(':');
}

export function restoreTarget(outputDir: string, originalRelativePath: string): string {
  const segments = originalRelativePath.split(/[\\/]+/).filter(Boolean);
  const name = segments.at(-1) ?? '';
  const fileName = name.toLowerCase().endsWith('.md') && isPlainSegment(name) ? name : 'untitled.md';
  const folder = segments.length > 1 ? segments[0] : null;
  return folder && isPlainSegment(folder) ? path.join(outputDir, folder, fileName) : path.join(outputDir, fileName);
}

function toListing(entry: TrashEntry): TrashedConversation {
  return {
    trashId: entry.trashId,
    title: entry.title,
    originalRelativePath: entry.originalRelativePath,
    deletedAt: entry.deletedAt,
    expiresAt: new Date(expiresAt(entry)).toISOString(),
  };
}

export async function listTrash(): Promise<TrashedConversation[]> {
  return lock.runExclusive(async () => {
    const entries = await readIndex().catch((err: unknown) => {
      console.warn(`[trash] could not read the index: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    });
    return entries
      .filter((entry) => existsSync(storedPath(entry.trashId)))
      .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
      .map(toListing);
  });
}

function withoutBusy(
  filePaths: readonly string[],
  busy: TrashBusyFile[],
  busyReasonOf: (filePath: string) => ConversationBusyReason | null,
): string[] {
  return filePaths.filter((filePath) => {
    const reason = busyReasonOf(filePath);
    if (reason) busy.push({ path: filePath, reason });
    return !reason;
  });
}

export async function trashConversations(filePaths: readonly string[], outputDir: string, now = new Date()): Promise<TrashResult> {
  return lock.runExclusive(async () => {
    const busy: TrashBusyFile[] = [];
    const busyReasonOf = busyReasonReader();
    const present = withoutBusy(filePaths.filter((filePath) => existsSync(filePath)), busy, busyReasonOf);
    let entries: TrashEntry[];
    try {
      entries = await readIndex();
    } catch {
      return { trashIds: [], failed: present, busy };
    }
    const planned = await Promise.all(present.map(async (filePath) => {
      const raw = await fs.readFile(filePath, 'utf-8').catch(() => null);
      const threadId: unknown = raw === null ? null : threadOf(raw).id;
      const entry: TrashEntry = {
        trashId: randomUUID(),
        originalRelativePath: path.relative(outputDir, path.resolve(filePath)).split(path.sep).join('/'),
        title: titleOf(raw, path.basename(filePath)),
        deletedAt: now.toISOString(),
        ...(isConversationId(threadId) ? { threadId } : {}),
      };
      return { filePath, entry };
    }));
    if (planned.length === 0) return { trashIds: [], failed: [], busy };
    try {
      await writeIndex([...entries, ...planned.map((item) => item.entry)]);
    } catch {
      return { trashIds: [], failed: present, busy };
    }
    const moved: TrashEntry[] = [];
    const movedPaths: string[] = [];
    const failed: string[] = [];
    let skipped = 0;
    for (const { filePath, entry } of planned) {
      const reason = conversationBusyReason(filePath);
      if (reason) {
        busy.push({ path: filePath, reason });
        skipped += 1;
        continue;
      }
      try {
        await moveFile(filePath, storedPath(entry.trashId));
        moved.push(entry);
        movedPaths.push(filePath);
      } catch {
        failed.push(filePath);
      }
    }
    if (failed.length + skipped > 0) await writeIndex([...entries, ...moved]).catch(() => undefined);
    await cancelAwaitingRunsIn(movedPaths, now);
    return { trashIds: moved.map((entry) => entry.trashId), failed, busy };
  });
}

export async function restoreFromTrash(trashIds: readonly unknown[], outputDir: string): Promise<string[]> {
  const wanted = new Set(trashIds.filter(isTrashId));
  if (wanted.size === 0) return [];
  return lock.runExclusive(async () => {
    const entries = await readIndex().catch(() => null);
    if (!entries) return [];
    const restored: string[] = [];
    const restoredIds = new Set<string>();
    for (const entry of entries) {
      if (!wanted.has(entry.trashId)) continue;
      let target = restoreTarget(outputDir, entry.originalRelativePath);
      if (!await fs.mkdir(path.dirname(target), { recursive: true }).then(() => true, () => false)) {
        target = path.join(outputDir, path.basename(target));
      }
      target = await getUniquePath(target, '');
      try {
        await moveFile(storedPath(entry.trashId), target);
      } catch {
        continue;
      }
      restored.push(target);
      restoredIds.add(entry.trashId);
    }
    if (restoredIds.size > 0) {
      await writeIndex(entries.filter((entry) => !restoredIds.has(entry.trashId))).catch(() => undefined);
    }
    return restored;
  });
}

async function unindexedFiles(entries: readonly TrashEntry[]): Promise<string[]> {
  const known = new Set(entries.map((entry) => entry.trashId));
  const names = await fs.readdir(conversationTrashDir()).catch((): string[] => []);
  return names
    .filter((name) => name.endsWith('.md'))
    .map((name) => name.slice(0, -'.md'.length))
    .filter((id) => isTrashId(id) && !known.has(id));
}

async function adoptUnindexedFiles(now: Date): Promise<void> {
  const entries = await readIndex().catch(() => null);
  if (!entries) return;
  const adopted = await Promise.all((await unindexedFiles(entries)).map(async (trashId): Promise<TrashEntry> => {
    const raw = await fs.readFile(storedPath(trashId), 'utf-8').catch(() => null);
    const threadId: unknown = raw === null ? null : threadOf(raw).id;
    const title = titleOf(raw, `${trashId}.md`);
    return {
      trashId,
      originalRelativePath: `${buildSafeFileNameFromTitle(title)}.md`,
      title,
      deletedAt: now.toISOString(),
      ...(isConversationId(threadId) ? { threadId } : {}),
    };
  }));
  if (adopted.length === 0) return;
  await writeIndex([...entries, ...adopted]);
  console.warn(`[trash] ${adopted.length} file(s) the index did not name are listed again`);
}

async function purgeEntries(pick: (entry: TrashEntry) => boolean, outputDir: string): Promise<number> {
  const entries = await readIndex().catch(() => null);
  if (!entries) return 0;
  const doomed = entries.filter(pick);
  const deleted: TrashEntry[] = [];
  for (const entry of doomed) {
    try {
      await fs.rm(storedPath(entry.trashId), { force: true });
      deleted.push(entry);
    } catch {
    }
  }
  const ids = new Set(deleted.flatMap((entry) => (entry.threadId ? [entry.threadId] : [])));
  if (deleted.length > 0) {
    const gone = new Set(deleted.map((entry) => entry.trashId));
    await writeIndex(entries.filter((entry) => !gone.has(entry.trashId)));
  }
  if (ids.size > 0) await forgetOrphanedConversations(ids, [outputDir, conversationTrashDir()]);
  return deleted.length;
}

export async function purgeTrash(trashIds: readonly unknown[] | 'all', outputDir: string): Promise<number> {
  const wanted = trashIds === 'all' ? null : new Set(trashIds.filter(isTrashId));
  if (wanted?.size === 0) return 0;
  return lock.runExclusive(async () => {
    if (wanted === null) {
      await adoptUnindexedFiles(new Date()).catch((err: unknown) => {
        console.warn(`[trash] could not list the files the index did not name: ${err instanceof Error ? err.message : String(err)}`);
      });
    }
    return purgeEntries((entry) => wanted === null || wanted.has(entry.trashId), outputDir);
  });
}

export async function sweepExpiredTrash(outputDir: string, now = new Date()): Promise<number> {
  return lock.runExclusive(async () => {
    await adoptUnindexedFiles(now).catch((err: unknown) => {
      console.warn(`[trash] could not list the files the index did not name: ${err instanceof Error ? err.message : String(err)}`);
    });
    return purgeEntries(
      (entry) => expiresAt(entry) <= now.getTime() || !existsSync(storedPath(entry.trashId)),
      outputDir,
    );
  });
}

export async function deleteConversationsPermanently(filePaths: readonly string[], outputDir: string): Promise<number> {
  return lock.runExclusive(async () => {
    await fs.mkdir(conversationTrashDir(), { recursive: true }).catch(() => undefined);
    const deleted = await deleteConversationFiles(filePaths, outputDir, [conversationTrashDir()]);
    await cancelAwaitingRunsIn(filePaths.filter((filePath) => !existsSync(filePath)));
    return deleted;
  });
}

let sweepTimer: ReturnType<typeof setInterval> | null = null;

export function startTrashSweep(onSwept: () => void): void {
  if (sweepTimer) return;
  const sweep = (): void => {
    void getOutputDir()
      .then((outputDir) => sweepExpiredTrash(outputDir))
      .then((count) => { if (count > 0) onSwept(); })
      .catch((err: unknown) => {
        console.warn(`[trash] sweep failed: ${err instanceof Error ? err.message : String(err)}`);
      });
  };
  sweep();
  sweepTimer = setInterval(sweep, DAY_MS);
  sweepTimer.unref?.();
}
