import { app } from 'electron';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { MANAGED_TOOL_ROWS } from '../../shared/managedTools';
import type { ManagedToolCopy, ManagedToolId, ManagedToolProgress, ManagedToolState } from '../../shared/managedTools';
import { writeFileAtomic } from '../atomicWrite';
import { Mutex } from '../flow/lanes';
import { executableName } from './paths';
import { toolSpec } from './specs';

export interface PersistedToolState {
  managedVersion?: string;
  customPath?: string;
  lastCheckedAt?: string;
  installError?: string;
}

interface Live {
  persisted: PersistedToolState;
  loaded: boolean;
  installing: boolean;
  progress?: ManagedToolProgress;
  active?: ManagedToolCopy;
  writeLock: Mutex;
}

let dataDirOverride: string | null = null;
let testDataDir: string | null = null;
const live = new Map<ManagedToolId, Live>();
const listeners = new Set<(state: ManagedToolState) => void>();

export function setManagedToolsDataDir(dir: string | null): void {
  dataDirOverride = dir;
  live.clear();
}

function dataDir(): string {
  if (dataDirOverride) return dataDirOverride;
  if (process.env.VITEST) {
    testDataDir ??= mkdtempSync(path.join(os.tmpdir(), 'yobi-test-tools-'));
    return testDataDir;
  }
  return app.getPath('userData');
}

export function toolRoot(id: ManagedToolId): string {
  return path.join(dataDir(), 'tools', id);
}

export function managedExecutable(id: ManagedToolId, platform: string = process.platform): string {
  return path.join(toolRoot(id), executableName(toolSpec(id).command, platform));
}

function statePath(id: ManagedToolId): string {
  return path.join(toolRoot(id), 'state.json');
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

export function normalizeToolState(raw: unknown): PersistedToolState {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const value = raw as Record<string, unknown>;
  const custom = str(value.customPath);
  return {
    ...(str(value.managedVersion) && /^[0-9A-Za-z._-]{1,64}$/.test(String(value.managedVersion)) ? { managedVersion: String(value.managedVersion) } : {}),
    ...(custom && path.isAbsolute(custom) ? { customPath: custom } : {}),
    ...(str(value.lastCheckedAt) ? { lastCheckedAt: String(value.lastCheckedAt) } : {}),
    ...(str(value.installError) ? { installError: String(value.installError) } : {}),
  };
}

function entry(id: ManagedToolId): Live {
  let found = live.get(id);
  if (!found) {
    found = { persisted: {}, loaded: false, installing: false, writeLock: new Mutex() };
    live.set(id, found);
  }
  if (!found.loaded) {
    try {
      found.persisted = normalizeToolState(JSON.parse(readFileSync(statePath(id), 'utf-8')));
    } catch {
      found.persisted = {};
    }
    if (found.persisted.managedVersion && !existsSync(managedExecutable(id))) found.persisted.managedVersion = undefined;
    found.loaded = true;
  }
  return found;
}

export function reloadManagedTools(): void {
  live.clear();
}

export function snapshot(id: ManagedToolId): ManagedToolState {
  const spec = toolSpec(id);
  const row = MANAGED_TOOL_ROWS.find((r) => r.id === id) ?? { id, name: spec.name, homepage: '' };
  const state = entry(id);
  const asset = spec.asset(process.platform, process.arch);
  return {
    id,
    name: row.name,
    homepage: row.homepage,
    supported: asset !== null,
    installing: state.installing,
    ...(state.progress ? { progress: { ...state.progress } } : {}),
    ...(state.active ? { active: { ...state.active } } : {}),
    ...(state.persisted.managedVersion ? { managedVersion: state.persisted.managedVersion } : {}),
    ...(state.persisted.customPath ? { customPath: state.persisted.customPath } : {}),
    downloadBytes: asset?.approxBytes ?? 0,
    minVersion: spec.minVersion,
    ...(state.persisted.lastCheckedAt ? { lastCheckedAt: state.persisted.lastCheckedAt } : {}),
    ...(state.persisted.installError ? { installError: state.persisted.installError } : {}),
  };
}

function broadcast(id: ManagedToolId): void {
  const state = snapshot(id);
  for (const listener of listeners) {
    try {
      listener(state);
    } catch {
    }
  }
}

export function onManagedToolState(listener: (state: ManagedToolState) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function readToolState(id: ManagedToolId): PersistedToolState {
  return { ...entry(id).persisted };
}

export async function updateToolState(id: ManagedToolId, mutate: (state: PersistedToolState) => void): Promise<ManagedToolState> {
  const state = entry(id);
  return state.writeLock.runExclusive(async () => {
    const next = { ...state.persisted };
    mutate(next);
    await fs.mkdir(toolRoot(id), { recursive: true });
    await writeFileAtomic(statePath(id), JSON.stringify(normalizeToolState(next), null, 2));
    state.persisted = normalizeToolState(next);
    broadcast(id);
    return snapshot(id);
  });
}

export function setInstalling(id: ManagedToolId, on: boolean): void {
  const state = entry(id);
  state.installing = on;
  if (!on) state.progress = undefined;
  broadcast(id);
}

export function setProgress(id: ManagedToolId, progress: ManagedToolProgress | undefined, notify = true): void {
  entry(id).progress = progress;
  if (notify) broadcast(id);
}

export function setActiveCopy(id: ManagedToolId, copy: ManagedToolCopy | undefined): void {
  const state = entry(id);
  const before = state.active;
  if (before?.path === copy?.path && before?.version === copy?.version && before?.source === copy?.source) return;
  state.active = copy;
  broadcast(id);
}
