import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { writeFileAtomic } from '../atomicWrite';
import { sendLog } from '../helpers';
import { Mutex } from './lanes';
import { getFlowDataDir } from './paths';
import { migrateRemovedTargetUrl } from '../../shared/types';
import type { FlowDefinition } from '../../shared/types';

export function createEntityId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getFlowsPath(): string {
  return path.join(getFlowDataDir(), 'flows.json');
}

export function migrateLoadedFlows(flows: FlowDefinition[]): FlowDefinition[] {
  for (const flow of flows) {
    for (const step of flow.steps ?? []) {
      const provider = step.config?.provider;
      if (typeof provider === 'string' && provider) step.config.provider = migrateRemovedTargetUrl(provider);
    }
  }
  return flows;
}

const READ_TRIES = 3;
const READ_RETRY_MS = 150;

let unread = false;

export function flowsFileUnread(): boolean {
  return unread;
}

async function readFlowsFile(target: string): Promise<string | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fs.readFile(target, 'utf-8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      if (attempt >= READ_TRIES) throw err;
      await new Promise((resolve) => setTimeout(resolve, READ_RETRY_MS));
    }
  }
}

export async function loadFlowsFromDisk(): Promise<FlowDefinition[]> {
  unread = false;
  let reason = 'not a list of flows';
  try {
    const raw = await readFlowsFile(getFlowsPath());
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) return migrateLoadedFlows(parsed as FlowDefinition[]);
  } catch (err) {
    reason = (err as NodeJS.ErrnoException).code ?? 'not valid JSON';
  }
  unread = true;
  sendLog(`⚠️ [Flow] flows.json could not be read (${reason}) — starting with no flows; the file is kept, and set aside before anything is saved`);
  return [];
}

async function keepUnreadFile(target: string): Promise<void> {
  const aside = path.join(path.dirname(target), `flows.corrupt-${Date.now()}.json`);
  try {
    await fs.rename(target, aside);
    sendLog(`⚠️ [Flow] kept the unreadable flows.json as ${path.basename(aside)}`);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  unread = false;
}

const saves = new Mutex();

export function saveFlowsToDisk(flows: FlowDefinition[]): Promise<void> {
  return saves.runExclusive(async () => {
    const target = getFlowsPath();
    await fs.mkdir(path.dirname(target), { recursive: true });
    if (unread) await keepUnreadFile(target);
    await writeFileAtomic(target, JSON.stringify(flows, null, 2));
  });
}
