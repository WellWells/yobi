import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { writeFileAtomic } from '../atomicWrite';
import { folderKey, folderNameProblem, normalizeFolderName } from '../../shared/conversationFolders';
import { FLOW_FOLDERS_FILE, parseFlowFolders, placeFlows } from '../../shared/flowFolders';
import type {
  FlowFolder,
  FlowFolderDeleteResult,
  FlowFolderMoveResult,
  FlowFolderResult,
} from '../../shared/flowFolders';
import type { FlowDefinition } from '../../shared/types';

export interface FlowFolderStoreDeps {
  dir: () => string;
  flowOrder: () => string[];
  reorder: (orderedIds: string[]) => Promise<FlowDefinition[]>;
  broadcast: (folders: FlowFolder[]) => void;
  log?: (line: string) => void;
}

const FILE_VERSION = 1;

function cloneFolders(folders: readonly FlowFolder[]): FlowFolder[] {
  return folders.map((folder) => ({ name: folder.name, flowIds: [...folder.flowIds] }));
}

export class FlowFolderStore {
  private folders: FlowFolder[] | null = null;
  private damaged = false;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: FlowFolderStoreDeps) {}

  private file(): string {
    return path.join(this.deps.dir(), FLOW_FOLDERS_FILE);
  }

  private run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.chain.then(task, task);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async load(): Promise<FlowFolder[]> {
    if (this.folders) return this.folders;
    let raw: string;
    try {
      raw = await fs.readFile(this.file(), 'utf-8');
    } catch (err: unknown) {
      this.damaged = (err as NodeJS.ErrnoException)?.code !== 'ENOENT';
      this.folders = [];
      return this.folders;
    }
    let parsed: FlowFolder[] | null = null;
    try {
      parsed = parseFlowFolders(JSON.parse(raw));
    } catch {
      parsed = null;
    }
    this.damaged = parsed === null;
    if (this.damaged) this.deps.log?.(`⚠️ [Flow] ${FLOW_FOLDERS_FILE} could not be read; the flow folders start empty`);
    this.folders = parsed ?? [];
    return this.folders;
  }

  private view(folders: readonly FlowFolder[]): FlowFolder[] {
    const known = new Set(this.deps.flowOrder());
    return folders.map((folder) => ({ name: folder.name, flowIds: folder.flowIds.filter((id) => known.has(id)) }));
  }

  private async save(folders: FlowFolder[]): Promise<void> {
    const file = this.file();
    await fs.mkdir(path.dirname(file), { recursive: true });
    if (this.damaged) {
      try {
        await fs.rename(file, `${file}.bak`);
        this.deps.log?.(`⚠️ [Flow] Kept the unreadable ${FLOW_FOLDERS_FILE} as ${FLOW_FOLDERS_FILE}.bak`);
      } catch (err: unknown) {
        if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err;
      }
      this.damaged = false;
    }
    await writeFileAtomic(file, JSON.stringify({ version: FILE_VERSION, folders }, null, 2));
    this.folders = folders;
    this.deps.broadcast(this.view(folders));
  }

  private find(folders: readonly FlowFolder[], name: string): number {
    const key = folderKey(normalizeFolderName(name));
    return folders.findIndex((folder) => folderKey(folder.name) === key);
  }

  list(): Promise<FlowFolder[]> {
    return this.run(async () => this.view(await this.load()));
  }

  create(name: string, restoreIds?: readonly string[]): Promise<FlowFolderResult> {
    return this.run(async () => {
      const folders = cloneFolders(await this.load());
      const known = new Set(this.deps.flowOrder());
      const filed = new Set(folders.flatMap((folder) => folder.flowIds));
      const returning = (restoreIds ?? []).filter((id) => known.has(id) && !filed.has(id));
      const existing = restoreIds ? this.find(folders, name) : -1;
      if (existing >= 0) {
        const folder = folders[existing]!;
        if (returning.length > 0) {
          folder.flowIds.push(...returning);
          await this.save(folders);
        }
        return { ok: true, name: folder.name };
      }
      const problem = folderNameProblem(name, folders.map((folder) => folder.name), undefined, 'label');
      if (problem) return { ok: false, error: problem };
      const created = normalizeFolderName(name);
      await this.save([...folders, { name: created, flowIds: returning }]);
      return { ok: true, name: created };
    });
  }

  rename(from: string, to: string): Promise<FlowFolderResult> {
    return this.run(async () => {
      const folders = cloneFolders(await this.load());
      const index = this.find(folders, from);
      if (index < 0) return { ok: false, error: 'missing' };
      const folder = folders[index]!;
      const problem = folderNameProblem(to, folders.map((each) => each.name), folder.name, 'label');
      if (problem) return { ok: false, error: problem };
      const renamed = normalizeFolderName(to);
      if (renamed !== folder.name) {
        folder.name = renamed;
        await this.save(folders);
      }
      return { ok: true, name: renamed };
    });
  }

  remove(name: string): Promise<FlowFolderDeleteResult> {
    return this.run(async () => {
      const folders = cloneFolders(await this.load());
      const index = this.find(folders, name);
      if (index < 0) return { ok: false, flowIds: [], error: 'missing' };
      const known = new Set(this.deps.flowOrder());
      const flowIds = folders[index]!.flowIds.filter((id) => known.has(id));
      folders.splice(index, 1);
      await this.save(folders);
      return { ok: true, flowIds };
    });
  }

  move(flowIds: readonly string[], folder: string, before?: string): Promise<FlowFolderMoveResult> {
    return this.run(async () => {
      const folders = cloneFolders(await this.load());
      const targetIndex = folder === '' ? -1 : this.find(folders, folder);
      if (folder !== '' && targetIndex < 0) return { ok: false, error: 'missing' };
      const order = this.deps.flowOrder();
      const known = new Set(order);
      const target = targetIndex >= 0 ? folders[targetIndex]!.name : '';
      const homeOf = (id: string): string => folders.find((each) => each.flowIds.includes(id))?.name ?? '';
      const moving = [...new Set(flowIds)].filter((id) => known.has(id) && (before !== undefined || homeOf(id) !== target));
      if (moving.length === 0) return { ok: true };
      const movingSet = new Set(moving);
      const before0 = JSON.stringify(folders);
      for (const each of folders) each.flowIds = each.flowIds.filter((id) => !movingSet.has(id));
      if (targetIndex >= 0) folders[targetIndex]!.flowIds.push(...moving);
      if (JSON.stringify(folders) !== before0) await this.save(folders);
      const home = new Map<string, string>();
      for (const each of folders) for (const id of each.flowIds) home.set(id, each.name);
      const placed = placeFlows(order, (id) => home.get(id) ?? '', moving, target, before);
      if (placed.every((id, index) => id === order[index])) return { ok: true };
      return { ok: true, flows: await this.deps.reorder(placed) };
    });
  }

  adoptDuplicate(sourceId: string, copyId: string): Promise<void> {
    return this.run(async () => {
      const folders = cloneFolders(await this.load());
      const folder = folders.find((each) => each.flowIds.includes(sourceId));
      if (!folder || folders.some((each) => each.flowIds.includes(copyId))) return;
      folder.flowIds.push(copyId);
      await this.save(folders);
    });
  }

  reload(): Promise<void> {
    return this.run(async () => {
      this.folders = null;
      this.deps.broadcast(this.view(await this.load()));
    });
  }
}

let instance: FlowFolderStore | null = null;

export function configureFlowFolders(deps: FlowFolderStoreDeps): FlowFolderStore {
  instance = new FlowFolderStore(deps);
  return instance;
}

export function getFlowFolderStore(): FlowFolderStore | null {
  return instance;
}
