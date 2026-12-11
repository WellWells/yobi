import * as fs from 'node:fs/promises';
import * as fsSync from 'node:fs';
import * as path from 'node:path';
import { writeFileAtomicSync } from '../atomicWrite';
import { getFlowDataDir } from './paths';

export interface TriggerRunState {
  nextRunAt?: string;
  lastRunAt?: string;
  onceFiredAt?: string;
  onceUnfinished?: boolean;
}

type ScheduleState = Record<string, TriggerRunState>;

const WRITE_DEBOUNCE_MS = 1_000;

let state: ScheduleState = {};
let writeTimer: NodeJS.Timeout | null = null;

function getStatePath(): string {
  return path.join(getFlowDataDir(), 'flow-schedule-state.json');
}

export function triggerStateKey(flowId: string, triggerIndex: number): string {
  return `${flowId}#${triggerIndex}`;
}

export async function loadScheduleState(): Promise<void> {
  try {
    const raw = await fs.readFile(getStatePath(), 'utf-8');
    const parsed: unknown = JSON.parse(raw);
    state = typeof parsed === 'object' && parsed !== null ? (parsed as ScheduleState) : {};
  } catch {
    state = {};
  }
}

export function getTriggerState(key: string): TriggerRunState | undefined {
  return state[key];
}

function persistNow(): void {
  try {
    const target = getStatePath();
    fsSync.mkdirSync(path.dirname(target), { recursive: true });
    writeFileAtomicSync(target, JSON.stringify(state, null, 2));
  } catch {
  }
}

function scheduleWrite(): void {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    writeTimer = null;
    persistNow();
  }, WRITE_DEBOUNCE_MS);
  writeTimer.unref?.();
}

export function flushScheduleState(): void {
  if (!writeTimer) return;
  clearTimeout(writeTimer);
  writeTimer = null;
  persistNow();
}

export function patchTriggerState(key: string, patch: TriggerRunState): void {
  state[key] = { ...state[key], ...patch };
  scheduleWrite();
}

export function pruneScheduleState(liveFlowIds: Iterable<string>): void {
  const live = new Set(liveFlowIds);
  let changed = false;
  for (const key of Object.keys(state)) {
    const flowId = key.slice(0, key.lastIndexOf('#'));
    if (!live.has(flowId)) {
      delete state[key];
      changed = true;
    }
  }
  if (changed) scheduleWrite();
}

export function resetScheduleState(next: ScheduleState = {}): void {
  state = next;
}
