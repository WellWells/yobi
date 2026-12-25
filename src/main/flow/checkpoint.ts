import { AsyncLocalStorage } from 'node:async_hooks';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { writeFileAtomic } from '../atomicWrite';
import { FlowUserError } from './userError';
import { CHECKPOINT_KINDS, getCheckpointPath, getFlowDataDir } from './paths';
import type { CheckpointKind } from './paths';

export type { CheckpointKind };

export interface CheckpointStore<T> {
  load: (stepId: string) => Promise<T | null>;
  save: (stepId: string, checkpoint: T) => Promise<void>;
}

const READ_RETRY_DELAYS_MS = [10, 20, 50, 100, 200, 400] as const;

async function readRecord(kind: CheckpointKind, stepId: string): Promise<string | null> {
  let file: string;
  try {
    file = getCheckpointPath(kind, stepId);
  } catch {
    return null;
  }
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fs.readFile(file, 'utf-8');
    } catch (err: unknown) {
      const { code } = err as NodeJS.ErrnoException;
      if (code === 'ENOENT' || code === 'ENOTDIR') return null;
      const delay = READ_RETRY_DELAYS_MS[attempt];
      if (delay === undefined) {
        throw new FlowUserError('flow.error.recordUnreadable', {}, `The record of what this step last read could not be opened (${code ?? 'unknown error'})`);
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

const scratchRun = new AsyncLocalStorage<Map<string, string>>();

export function runWithScratchCheckpoints<T>(fn: () => Promise<T>): Promise<T> {
  return scratchRun.run(new Map(), fn);
}

export function makeCheckpointStore<T>(kind: CheckpointKind): CheckpointStore<T> {
  async function load(stepId: string): Promise<T | null> {
    const scratch = scratchRun.getStore();
    const written = scratch?.get(getCheckpointPath(kind, stepId));
    if (written !== undefined) return JSON.parse(written) as T;
    const raw = await readRecord(kind, stepId);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async function save(stepId: string, checkpoint: T): Promise<void> {
    const filePath = getCheckpointPath(kind, stepId);
    const scratch = scratchRun.getStore();
    if (scratch) {
      scratch.set(filePath, JSON.stringify(checkpoint));
      return;
    }
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await writeFileAtomic(filePath, JSON.stringify(checkpoint, null, 2));
  }

  return { load, save };
}

export async function pruneOrphanCheckpoints(activeStepIds: Set<string>): Promise<void> {
  const dir = path.join(getFlowDataDir(), 'flow-checkpoints');
  let files: string[];
  try {
    files = await fs.readdir(dir);
  } catch {
    return;
  }

  await Promise.all(files.map(async (file) => {
    if (!file.endsWith('.json')) return;
    const base = file.slice(0, -'.json'.length);
    const kind = CHECKPOINT_KINDS.find((k) => base.startsWith(`${k}-`));
    if (!kind) return;
    const stepId = base.slice(kind.length + 1);
    if (activeStepIds.has(stepId)) return;
    try {
      await fs.unlink(path.join(dir, file));
    } catch {
    }
  }));
}
