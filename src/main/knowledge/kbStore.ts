import * as fs from 'node:fs';
import * as path from 'node:path';
import type { KnowledgeBase } from '../../shared/knowledgeBase';
import type { KnowledgeStatus } from '../../shared/knowledgeStatus';
import { raceAbort } from '../promiseRace';
import { SharedWork } from '../sharedWork';
import { KbIndex, KB_INDEX_SCHEMA_VERSION } from './kbIndex';
import { rememberSummarisedContent } from './kbMoved';
import { syncKbFolder } from './kbSync';
import type { KbSyncResult } from './kbSync';

export type KbStatus = KnowledgeStatus;

export const KB_FRESH_MS = 60_000;

let baseDir = '';
let folderNow: ((id: string) => string | undefined) | undefined;
const indexes = new Map<string, { folder: string; index: KbIndex }>();
const syncs = new SharedWork<KbSyncResult>();
interface RunningSync {
  folder: string;
  stop: AbortController;
  done: Promise<KbSyncResult>;
}
const running = new Map<string, RunningSync>();
const remembering = new Set<string>();
const statuses = new Map<string, { folder: string; status: KbStatus }>();
const listeners = new Set<(status: KbStatus) => void>();

export function setKnowledgeDirectory(dir: string, folderOf?: (id: string) => string | undefined): void {
  baseDir = dir;
  folderNow = folderOf;
}

function isCurrent(kb: KnowledgeBase): boolean {
  return !folderNow || folderNow(kb.id) === kb.folder;
}

function assertCurrent(kb: KnowledgeBase): void {
  if (!isCurrent(kb)) throw new Error(`the knowledge base "${kb.name}" was given another folder, or removed, meanwhile`);
}

export function onKbStatus(listener: (status: KbStatus) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function indexFile(id: string): string {
  if (!baseDir) throw new Error('knowledge directory is not set');
  return path.join(baseDir, `${id}.sqlite`);
}

function removeIndexFiles(id: string): void {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.rmSync(`${indexFile(id)}${suffix}`, { force: true });
    } catch {
    }
  }
}

function openIndex(kb: KnowledgeBase): KbIndex {
  assertCurrent(kb);
  const open = indexes.get(kb.id);
  if (open && open.folder === kb.folder) return open.index;
  if (open) {
    open.index.close();
    indexes.delete(kb.id);
  }
  fs.mkdirSync(baseDir, { recursive: true });
  let index = new KbIndex(indexFile(kb.id));
  const madeFor = index.meta('folder');
  if ((madeFor && madeFor !== kb.folder) || index.meta('schema') !== KB_INDEX_SCHEMA_VERSION) {
    const carried = index.summariesToCarry();
    index.close();
    removeIndexFiles(kb.id);
    index = new KbIndex(indexFile(kb.id));
    index.carrySummaries(carried);
  }
  index.setMeta('folder', kb.folder);
  indexes.set(kb.id, { folder: kb.folder, index });
  return index;
}

export async function foldOlderIndex(kb: KnowledgeBase, signal?: AbortSignal): Promise<void> {
  if (!fs.existsSync(indexFile(kb.id))) return;
  const index = openIndex(kb);
  while (indexes.get(kb.id)?.index === index && index.foldOlderChunks()) {
    await new Promise((resolve) => setImmediate(resolve));
    signal?.throwIfAborted();
  }
}

function emptyStatus(id: string): KbStatus {
  return { id, state: 'idle', done: 0, total: 0, files: 0, chunks: 0, chars: 0, failed: 0, capped: false, syncedAt: 0, error: '', folderMissing: false };
}

function publish(kb: KnowledgeBase, status: KbStatus): void {
  if (!isCurrent(kb)) return;
  statuses.set(kb.id, { folder: kb.folder, status });
  for (const listener of listeners) listener(status);
}

function countFailed(index: KbIndex): number {
  return index.files().filter((file) => file.error && file.aiChars === 0).length;
}

export function refreshKbStatus(kb: KnowledgeBase): void {
  if (running.has(kb.id)) return;
  const index = openIndex(kb);
  publish(kb, { ...kbStatus(kb), ...index.totals(), failed: countFailed(index) });
}

export function kbStatus(kb: KnowledgeBase): KbStatus {
  const known = statuses.get(kb.id);
  if (known?.folder === kb.folder) return known.status;
  const status = emptyStatus(kb.id);
  if (!baseDir || !fs.existsSync(indexFile(kb.id))) return status;
  try {
    const index = openIndex(kb);
    const syncedAt = Number(index.meta('synced_at')) || 0;
    return { ...status, ...index.totals(), failed: countFailed(index), syncedAt };
  } catch {
    return status;
  }
}

export interface KbSyncCallOptions {
  uiLanguage: string;
  signal?: AbortSignal;
}

function rememberInBackground(kb: KnowledgeBase, index: KbIndex): void {
  if (remembering.has(kb.id)) return;
  remembering.add(kb.id);
  void rememberSummarisedContent(index, kb.folder).catch(() => undefined).finally(() => remembering.delete(kb.id));
}

async function readFolder(kb: KnowledgeBase, uiLanguage: string, signal: AbortSignal): Promise<KbSyncResult> {
  signal.throwIfAborted();
  assertCurrent(kb);
  const before = kbStatus(kb);
  if (!fs.existsSync(kb.folder) || !fs.statSync(kb.folder).isDirectory()) {
    publish(kb, { ...before, state: 'error', error: `folder not found: ${kb.folder}`, folderMissing: true });
    throw new Error(`the knowledge base folder is not there: ${kb.folder}`);
  }
  const index = openIndex(kb);
  const readable = { ...before, done: 0, total: 0, error: '', folderMissing: false };
  publish(kb, { ...readable, state: 'indexing' });
  try {
    await foldOlderIndex(kb, signal);
    const syncedAt = Date.now();
    const result = await syncKbFolder(kb.folder, index, {
      uiLanguage,
      signal,
      onProgress: ({ done, total }) => publish(kb, { ...kbStatus(kb), state: 'indexing', done, total }),
    });
    signal.throwIfAborted();
    index.setMeta('synced_at', String(syncedAt));
    publish(kb, { ...emptyStatus(kb.id), ...index.totals(), failed: countFailed(index), capped: result.capped, syncedAt });
    rememberInBackground(kb, index);
    return result;
  } catch (err) {
    if (!signal.aborted) {
      publish(kb, { ...kbStatus(kb), state: 'error', error: err instanceof Error ? err.message : String(err) });
    } else if (indexes.get(kb.id)?.index === index) {
      publish(kb, { ...readable, state: 'idle', ...index.totals(), failed: countFailed(index) });
    }
    throw err;
  }
}

function startSync(kb: KnowledgeBase, uiLanguage: string, signal: AbortSignal): Promise<KbSyncResult> {
  assertCurrent(kb);
  const before = running.get(kb.id);
  if (before && before.folder !== kb.folder) before.stop.abort();
  const stop = new AbortController();
  const read = (): Promise<KbSyncResult> => readFolder(kb, uiLanguage, AbortSignal.any([signal, stop.signal]));
  const done = (before ? before.done.catch(() => undefined).then(read) : read())
    .finally(() => { if (running.get(kb.id)?.done === done) running.delete(kb.id); });
  running.set(kb.id, { folder: kb.folder, stop, done });
  return done;
}

function shareSync(kb: KnowledgeBase, opts: KbSyncCallOptions): Promise<KbSyncResult> {
  return syncs.run(`${kb.id} ${kb.folder}`, (signal) => startSync(kb, opts.uiLanguage, signal), opts.signal);
}

export async function syncKnowledgeBase(kb: KnowledgeBase, opts: KbSyncCallOptions): Promise<KbSyncResult> {
  const before = running.get(kb.id);
  if (before?.folder === kb.folder) await raceAbort(before.done.then(() => undefined, () => undefined), opts.signal);
  return shareSync(kb, opts);
}

export async function ensureKnowledgeBaseFresh(kb: KnowledgeBase, opts: KbSyncCallOptions): Promise<void> {
  await foldOlderIndex(kb, opts.signal);
  if (running.has(kb.id)) await shareSync(kb, opts);
  if (Date.now() - kbStatus(kb).syncedAt > KB_FRESH_MS) await shareSync(kb, opts);
}

export function knowledgeBaseIndex(kb: KnowledgeBase): KbIndex {
  return openIndex(kb);
}

export function dropKnowledgeBase(id: string): void {
  running.get(id)?.stop.abort();
  const open = indexes.get(id);
  if (open) {
    open.index.close();
    indexes.delete(id);
  }
  statuses.delete(id);
  if (baseDir) removeIndexFiles(id);
}

export function closeKnowledgeBases(): void {
  for (const { stop } of running.values()) stop.abort();
  for (const { index } of indexes.values()) index.close();
  indexes.clear();
  statuses.clear();
}
