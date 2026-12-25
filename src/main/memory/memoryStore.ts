import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { writeFileAtomic } from '../atomicWrite';
import { getFlowDataDir } from '../flow/paths';
import { Mutex } from '../flow/lanes';
import { sendLog } from '../helpers';
import { emptyMemoryState, normalizeMemoryState } from './memoryState';
import type { UserMemoryState } from './memoryState';

export const USER_MEMORY_DIR = 'user-memory';
const USER_MEMORY_FILE = 'memory.json';

export function userMemoryDir(): string {
  return path.join(getFlowDataDir(), USER_MEMORY_DIR);
}

function userMemoryPath(): string {
  return path.join(userMemoryDir(), USER_MEMORY_FILE);
}

type Listener = (state: UserMemoryState) => void;
const listeners = new Set<Listener>();

export function onUserMemoryChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

interface Loaded {
  state: UserMemoryState;
  corrupt: boolean;
  unreadable?: boolean;
}

async function readState(): Promise<Loaded> {
  let raw: string;
  try {
    raw = await fs.readFile(userMemoryPath(), 'utf-8');
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { state: emptyMemoryState(), corrupt: false };
    sendLog(`⚠️ [Memory] could not read the memory file: ${err instanceof Error ? err.message : String(err)}`);
    return { state: emptyMemoryState(), corrupt: false, unreadable: true };
  }
  try {
    return { state: normalizeMemoryState(JSON.parse(raw)), corrupt: false };
  } catch {
    return { state: emptyMemoryState(), corrupt: true };
  }
}

export async function loadUserMemoryChecked(): Promise<{ state: UserMemoryState; trusted: boolean }> {
  const loaded = await readState();
  return { state: loaded.state, trusted: !loaded.corrupt && !loaded.unreadable };
}

export async function loadUserMemory(): Promise<UserMemoryState> {
  return (await readState()).state;
}

const writes = new Mutex();

async function writeState(state: UserMemoryState): Promise<void> {
  const file = userMemoryPath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeFileAtomic(file, JSON.stringify(state, null, 2));
}

export async function updateUserMemory<T>(
  mutate: (state: UserMemoryState) => { state: UserMemoryState; result: T } | null,
): Promise<{ state: UserMemoryState; result: T | null }> {
  return writes.runExclusive(async () => {
    const loaded = await readState();
    if (loaded.unreadable) throw new Error('The memory file could not be read, so nothing was changed');
    const change = mutate(loaded.state);
    if (!change) return { state: loaded.state, result: null };
    if (loaded.corrupt) {
      const aside = path.join(userMemoryDir(), `memory.corrupt-${Date.now()}.json`);
      await fs.rename(userMemoryPath(), aside).catch(() => {});
      sendLog(`⚠️ [Memory] memory file was unreadable — kept it as ${path.basename(aside)}`);
    }
    await writeState(change.state);
    for (const listener of listeners) listener(change.state);
    return { state: change.state, result: change.result };
  });
}

export function whileMemoryUnchanged<T>(work: () => Promise<T>): Promise<T> {
  return writes.runExclusive(work);
}

export async function announceUserMemory(): Promise<void> {
  await writes.runExclusive(async () => {
    const { state, unreadable } = await readState();
    if (unreadable) return;
    for (const listener of listeners) listener(state);
  });
}

export async function deleteUserMemoryFiles(): Promise<void> {
  await fs.rm(userMemoryDir(), { recursive: true, force: true }).catch(() => {});
}
