import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { chunkDocument } from './kbChunk';
import { extractKbDocument, isKbFile, KB_MAX_FILE_BYTES, retryWithOcr } from './kbExtract';
import type { KbIndex } from './kbIndex';
import { carryMovedSummaries, rememberContent, restoreCarriedSummary } from './kbMoved';

export const KB_MAX_FILES = 20_000;
const SKIPPED_DIRS = new Set(['node_modules', '$recycle.bin', 'system volume information', '__pycache__']);

export interface KbFolderFile {
  rel: string;
  abs: string;
  mtime: number;
  size: number;
  created?: number;
  skip?: 'tooLarge' | 'empty';
}

export const KB_TOO_LARGE_ERROR = 'too large: past the 100 MB a knowledge base reads';
export const KB_EMPTY_ERROR = 'empty: no text in the file';

export interface KbSyncProgress {
  done: number;
  total: number;
}

export interface KbSyncResult {
  added: number;
  updated: number;
  removed: number;
  failed: number;
  capped: boolean;
}

function skipName(name: string): boolean {
  return name.startsWith('.') || name.startsWith('~$');
}

export interface KbFolderListing {
  files: KbFolderFile[];
  capped: boolean;
  partial: boolean;
}

export async function statKbFile(abs: string, rel: string): Promise<KbFolderFile> {
  const stat = await fs.stat(abs);
  const skip = stat.size > KB_MAX_FILE_BYTES ? 'tooLarge' : stat.size === 0 ? 'empty' : undefined;
  return {
    rel,
    abs,
    mtime: Math.floor(stat.mtimeMs),
    size: stat.size,
    ...(stat.birthtimeMs > 0 ? { created: Math.floor(stat.birthtimeMs) } : {}),
    ...(skip ? { skip } : {}),
  };
}

export async function listKbFolder(folder: string, max = KB_MAX_FILES): Promise<KbFolderListing> {
  const files: KbFolderFile[] = [];
  const pending = [''];
  let partial = false;
  while (pending.length > 0) {
    const relDir = pending.shift() ?? '';
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(path.join(folder, relDir), { withFileTypes: true });
    } catch {
      partial = true;
      continue;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (skipName(entry.name)) continue;
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name.toLowerCase())) pending.push(rel);
        continue;
      }
      if (!entry.isFile() || !isKbFile(entry.name)) continue;
      try {
        files.push(await statKbFile(path.join(folder, rel), rel));
      } catch {
        partial = true;
        continue;
      }
      if (files.length >= max) return { files, capped: true, partial };
    }
  }
  return { files, capped: false, partial };
}

async function isGone(folder: string, rel: string): Promise<boolean> {
  try {
    await fs.stat(path.join(folder, ...rel.split('/')));
    return false;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'ENOTDIR';
  }
}

function yieldToLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function readError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.replace(/^file_read:\s*/, '').slice(0, 300) || 'unreadable';
}

function notOpened(error: string): boolean {
  return /^(?:EBUSY|EPERM|EACCES|EAGAIN|EMFILE|ENFILE|EIO|UNKNOWN)\b/.test(error);
}

export interface KbSyncOptions {
  uiLanguage: string;
  signal?: AbortSignal;
  onProgress?: (progress: KbSyncProgress) => void;
}

export async function syncKbFolder(folder: string, index: KbIndex, opts: KbSyncOptions): Promise<KbSyncResult> {
  const { files, capped, partial } = await listKbFolder(folder);
  const known = new Map(index.files().map((row) => [row.path, row]));
  const result: KbSyncResult = { added: 0, updated: 0, removed: 0, failed: 0, capped };
  const present = new Set(files.map((file) => file.rel));
  const gone = new Set<string>();
  for (const rel of known.keys()) {
    if (present.has(rel)) continue;
    if ((partial || capped) && !(await isGone(folder, rel))) continue;
    gone.add(rel);
  }
  const changed = files.filter((file) => {
    const row = known.get(file.rel);
    return !row || row.mtime !== file.mtime || row.size !== file.size
      || retryWithOcr(file.rel, row.error) || notOpened(row.error);
  });
  const undecided = await carryMovedSummaries(index, files, {
    gone, changed: new Set(changed.map((file) => file.rel)), ...(opts.signal ? { signal: opts.signal } : {}),
  });
  if (opts.signal?.aborted) return result;
  index.carrySummaries(index.summariesToCarry().filter(({ path: rel }) => undecided.has(rel) && !gone.has(rel)));
  for (const rel of undecided) gone.delete(rel);
  for (const rel of gone) index.removeFile(rel);
  result.removed = gone.size;
  opts.onProgress?.({ done: 0, total: changed.length });
  for (const [i, file] of changed.entries()) {
    if (opts.signal?.aborted) break;
    const title = path.basename(file.rel);
    try {
      if (file.skip) throw new Error(file.skip === 'tooLarge' ? KB_TOO_LARGE_ERROR : KB_EMPTY_ERROR);
      const { text, ocr, cut } = await extractKbDocument(file.abs, opts.uiLanguage, opts.signal);
      if (!text.trim()) throw new Error(KB_EMPTY_ERROR);
      index.putFile(file.rel, file.mtime, file.size, chunkDocument(title, text), '', ocr, cut);
    } catch (err) {
      if (opts.signal?.aborted) break;
      const error = readError(err);
      const row = known.get(file.rel);
      if (row && notOpened(error) && row.error === error && row.mtime === file.mtime && row.size === file.size) continue;
      index.putFile(file.rel, file.mtime, file.size, [], error);
      result.failed += 1;
    }
    restoreCarriedSummary(index, file.rel, undecided.has(file.rel));
    await rememberContent(index, folder, file.rel, opts.signal);
    if (known.has(file.rel)) result.updated += 1;
    else result.added += 1;
    opts.onProgress?.({ done: i + 1, total: changed.length });
    await yieldToLoop();
  }
  return result;
}
