import * as fs from 'node:fs';
import * as path from 'node:path';
import type { KnowledgeBase } from '../../shared/knowledgeBase';

export const KB_WATCH_QUIET_MS = 3_000;
export const KB_STARTUP_SYNC_DELAY_MS = 15_000;

export const KB_WATCH_RETRY_MS = 60_000;

type Watch = (folder: string, onEvent: (file: string | null) => void, onError: () => void) => { close: () => void };

export interface KbWatchDeps {
  bases: () => readonly KnowledgeBase[];
  sync: (kb: KnowledgeBase) => Promise<unknown>;
  relevant: (file: string) => boolean;
  isFolder?: (abs: string) => boolean;
  watch?: Watch;
}

function nodeWatch(folder: string, onEvent: (file: string | null) => void, onError: () => void): { close: () => void } {
  const watcher = fs.watch(folder, { recursive: true, persistent: false }, (_event, file) => onEvent(file ? String(file) : null));
  watcher.on('error', () => {
    watcher.close();
    onError();
  });
  return watcher;
}

function isFolderOnDisk(abs: string): boolean {
  try {
    return fs.statSync(abs).isDirectory();
  } catch {
    return false;
  }
}

interface Entry {
  folder: string;
  watcher: { close: () => void };
  timer: ReturnType<typeof setTimeout> | null;
  syncing: boolean;
  again: boolean;
}

export function createKbWatcher(deps: KbWatchDeps) {
  const watch = deps.watch ?? nodeWatch;
  const isFolder = deps.isFolder ?? isFolderOnDisk;
  const entries = new Map<string, Entry>();
  let retry: ReturnType<typeof setTimeout> | null = null;

  const run = (id: string): void => {
    const entry = entries.get(id);
    const kb = deps.bases().find((base) => base.id === id);
    if (!entry || !kb) return;
    if (entry.syncing) {
      entry.again = true;
      return;
    }
    entry.syncing = true;
    void deps.sync(kb).catch(() => undefined).finally(() => {
      entry.syncing = false;
      if (!entry.again) return;
      entry.again = false;
      run(id);
    });
  };

  const schedule = (id: string): void => {
    const entry = entries.get(id);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      entry.timer = null;
      run(id);
    }, KB_WATCH_QUIET_MS);
  };

  const close = (id: string): void => {
    const entry = entries.get(id);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    entry.watcher.close();
    entries.delete(id);
  };

  const refresh = (): void => {
    const bases = deps.bases();
    for (const [id, entry] of entries) {
      const kb = bases.find((base) => base.id === id);
      if (!kb || kb.folder !== entry.folder) close(id);
    }
    for (const kb of bases) {
      if (entries.has(kb.id)) continue;
      try {
        const watcher = watch(kb.folder, (file) => {
          if (file === null || deps.relevant(file) || !path.extname(file) || isFolder(path.join(kb.folder, file))) schedule(kb.id);
        }, () => {
          close(kb.id);
          if (retry) return;
          retry = setTimeout(() => {
            retry = null;
            refresh();
            syncAll();
          }, KB_WATCH_RETRY_MS);
        });
        entries.set(kb.id, { folder: kb.folder, watcher, timer: null, syncing: false, again: false });
      } catch {
      }
    }
  };

  const syncAll = (): void => {
    for (const kb of deps.bases()) if (entries.has(kb.id)) run(kb.id);
  };

  const closeAll = (): void => {
    if (retry) clearTimeout(retry);
    retry = null;
    for (const id of [...entries.keys()]) close(id);
  };

  return { refresh, syncAll, closeAll, watching: () => [...entries.keys()] };
}
