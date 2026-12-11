import * as fs from 'node:fs/promises';
import * as fsSync from 'node:fs';
import * as path from 'node:path';
import { createFileQueue } from './fileQueue';
import { isRenameLocked, renameWhenUnlocked } from './managedTools/rename';

const RENAME_RETRY_DELAYS_MS = [10, 20, 50, 100, 200, 400] as const;

export const inWriteOrder = createFileQueue();

let seq = 0;

function tempPathFor(file: string): string {
  return path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}-${seq++}.tmp`);
}

export function writeFileAtomic(file: string, content: string | Uint8Array): Promise<void> {
  return inWriteOrder(file, () => replaceFile(file, content));
}

export async function replaceFile(file: string, content: string | Uint8Array): Promise<void> {
  const tmp = tempPathFor(file);
  try {
    if (typeof content === 'string') await fs.writeFile(tmp, content, 'utf-8');
    else await fs.writeFile(tmp, content);
    await renameWhenUnlocked(tmp, file, undefined, RENAME_RETRY_DELAYS_MS);
  } catch (err: unknown) {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
}

function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function renameSyncWhenUnlocked(from: string, to: string): void {
  for (const delay of RENAME_RETRY_DELAYS_MS) {
    try {
      fsSync.renameSync(from, to);
      return;
    } catch (err: unknown) {
      if (!isRenameLocked(err)) throw err;
      pause(delay);
    }
  }
  fsSync.renameSync(from, to);
}

export function writeFileAtomicSync(file: string, content: string): void {
  const tmp = tempPathFor(file);
  try {
    fsSync.writeFileSync(tmp, content, 'utf-8');
    renameSyncWhenUnlocked(tmp, file);
  } catch (err: unknown) {
    try {
      fsSync.rmSync(tmp, { force: true });
    } catch {
    }
    throw err;
  }
}
