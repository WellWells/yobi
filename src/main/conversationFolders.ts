import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  folderKey,
  folderNameProblem,
  isSystemFolder,
  normalizeFolderName,
} from '../shared/conversationFolders';
import type {
  ConversationFolder,
  FolderActionResult,
  FolderDeleteResult,
} from '../shared/conversationFolders';
import type { ConversationMove } from '../shared/conversationMove';
import { withConversationFile } from './chat/conversationStore';
import { conversationBusyReason } from './conversationBusy';
import { conversationIdAt, listConversationFiles } from './conversationIndex';
import { announceConversationMoves } from './conversationMove';
import { trashConversations } from './conversationTrash';
import { getOutputDir } from './files';
import { busyReasonReader } from './conversationBusyCheck';
import { sendLog } from './helpers';

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export async function listConversationFolders(): Promise<ConversationFolder[]> {
  const root = await getOutputDir();
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => ({ name: entry.name, system: isSystemFolder(entry.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function findFolder(name: unknown): Promise<ConversationFolder | null> {
  if (typeof name !== 'string') return null;
  const key = folderKey(normalizeFolderName(name));
  if (!key) return null;
  return (await listConversationFolders()).find((folder) => folderKey(folder.name) === key) ?? null;
}

export interface CreateFolderOptions {
  restoring?: boolean;
}

export async function createConversationFolder(raw: unknown, options: CreateFolderOptions = {}): Promise<FolderActionResult> {
  if (typeof raw !== 'string') return { ok: false, error: 'empty' };
  const name = normalizeFolderName(raw);
  const existing = (await listConversationFolders()).map((folder) => folder.name);
  if (options.restoring) {
    const back = existing.find((other) => folderKey(other) === folderKey(name));
    if (back) return { ok: true, name: back };
  }
  const problem = folderNameProblem(name, existing, options.restoring ? name : undefined);
  if (problem) return { ok: false, error: problem };
  try {
    await fs.mkdir(path.join(await getOutputDir(), name));
    return { ok: true, name };
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return { ok: false, error: 'duplicate' };
    sendLog(`⚠️ Could not create the folder ${name}: ${errorText(err)}`);
    return { ok: false, error: 'failed' };
  }
}

function busyConversations(files: readonly string[]): Set<string> {
  const busyReasonOf = busyReasonReader();
  return new Set(files.filter((file) => busyReasonOf(file) !== null));
}

function holdingFiles<T>(files: readonly string[], work: () => Promise<T>): Promise<T> {
  const held = files.reduceRight<() => Promise<T>>((inner, file) => () => withConversationFile(file, inner), work);
  return held();
}

class FolderBusyError extends Error {}

export async function renameConversationFolder(fromRaw: unknown, toRaw: unknown): Promise<FolderActionResult> {
  const folder = await findFolder(fromRaw);
  if (!folder) return { ok: false, error: 'missing' };
  if (folder.system) return { ok: false, error: 'system' };
  if (typeof toRaw !== 'string') return { ok: false, error: 'empty' };
  const name = normalizeFolderName(toRaw);
  if (name === folder.name) return { ok: true, name };
  const existing = (await listConversationFolders()).map((entry) => entry.name);
  const problem = folderNameProblem(name, existing, folder.name);
  if (problem) return { ok: false, error: problem };

  const root = await getOutputDir();
  const fromDir = path.join(root, folder.name);
  const toDir = path.join(root, name);
  const files = await listConversationFiles(fromDir);
  if (busyConversations(files).size > 0) return { ok: false, error: 'busy' };

  try {
    await holdingFiles(files, async () => {
      if (files.some((file) => conversationBusyReason(file) !== null)) throw new FolderBusyError();
      await fs.rename(fromDir, toDir);
    });
  } catch (err: unknown) {
    if (err instanceof FolderBusyError) return { ok: false, error: 'busy' };
    sendLog(`⚠️ Could not rename the folder ${folder.name}: ${errorText(err)}`);
    return { ok: false, error: 'failed' };
  }

  const moves: Array<ConversationMove & { id?: string }> = await Promise.all(files.map(async (from) => {
    const to = path.join(toDir, path.relative(fromDir, from));
    const id = await conversationIdAt(to);
    return id ? { from, to, id } : { from, to };
  }));
  sendLog(`📁 Renamed the folder ${folder.name} to ${name}`);
  await announceConversationMoves(moves);
  return { ok: true, name };
}

async function removeIfEmpty(dir: string): Promise<boolean> {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => null);
  if (!entries) return false;
  for (const entry of entries) {
    if (entry.isDirectory()) await removeIfEmpty(path.join(dir, entry.name));
  }
  return fs.rmdir(dir).then(() => true, () => false);
}

export async function deleteConversationFolder(raw: unknown): Promise<FolderDeleteResult & { trashedPaths: string[] }> {
  const folder = await findFolder(raw);
  const empty = { trashIds: [], busy: 0, failed: 0, removed: false, trashedPaths: [] };
  if (!folder) return { ok: false, ...empty, error: 'missing' };
  const root = await getOutputDir();
  const dir = path.join(root, folder.name);
  const files = await listConversationFiles(dir);
  const busy = busyConversations(files);
  const free = files.filter((file) => !busy.has(file));

  let trashIds: string[] = [];
  let failed: string[] = [];
  let lateBusy: string[] = [];
  if (free.length > 0) {
    try {
      const result = await trashConversations(free, root);
      ({ trashIds, failed } = result);
      lateBusy = result.busy.map((item) => item.path);
    } catch (err: unknown) {
      sendLog(`⚠️ Could not move the folder ${folder.name} to Recently Deleted: ${errorText(err)}`);
      return { ok: false, ...empty, busy: busy.size, failed: free.length, error: 'failed' };
    }
  }
  const left = new Set([...failed, ...lateBusy]);
  const removed = await removeIfEmpty(dir);
  sendLog(`🗑️ Deleted the folder ${folder.name}: ${trashIds.length} conversation(s) to Recently Deleted${removed ? '' : ', folder kept'}`);
  return {
    ok: true,
    trashIds,
    busy: busy.size + lateBusy.length,
    failed: failed.length,
    removed,
    trashedPaths: trashIds.length > 0 ? free.filter((file) => !left.has(file)) : [],
  };
}
