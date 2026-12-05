import { create } from 'zustand';
import type { FlowFolder } from '../../../shared/flowFolders';
import type { FlowFolderRunState } from '../../../shared/flowFolderRun';
import { folderKey } from '../../../shared/conversationFolders';
import { flowFolderApi } from '../api/electronApi';
import { parseStoredOpenFolders } from './folderStore';
import { FLOW_SECTIONS } from '../views/flow/flowSidebarRows';
import type { FlowSectionKey } from '../views/flow/flowSidebarRows';

const OPEN_STORAGE_KEY = 'yobi-flow-folders-open';
const SECTIONS_STORAGE_KEY = 'yobi-flow-sections-collapsed';
const HOME_CLOSED_STORAGE_KEY = 'yobi-flow-home-closed';

export function homeGroupKey(name: string | null): string {
  return name === null ? '' : folderKey(name);
}

export function parseStoredSections(raw: string | null): Set<FlowSectionKey> {
  if (!raw) return new Set();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((entry): entry is FlowSectionKey => (FLOW_SECTIONS as readonly unknown[]).includes(entry)));
  } catch {
    return new Set();
  }
}

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, values: Iterable<string>): void {
  try {
    localStorage.setItem(key, JSON.stringify([...values]));
  } catch {
  }
}

interface FlowFolderState {
  folders: FlowFolder[];
  open: ReadonlySet<string>;
  collapsed: ReadonlySet<FlowSectionKey>;
  setFolders: (folders: FlowFolder[]) => void;
  setOpen: (name: string, open: boolean) => void;
  toggleOpen: (name: string) => void;
  renameOpen: (from: string, to: string) => void;
  setCollapsed: (section: FlowSectionKey, collapsed: boolean) => void;
  toggleCollapsed: (section: FlowSectionKey) => void;
  homeClosed: ReadonlySet<string>;
  toggleHomeClosed: (name: string | null) => void;
  runs: Readonly<Record<string, FlowFolderRunState>>;
  setRuns: (states: readonly FlowFolderRunState[]) => void;
}

export const useFlowFolderStore = create<FlowFolderState>((set, get) => ({
  folders: [],
  open: parseStoredOpenFolders(readStored(OPEN_STORAGE_KEY)),
  collapsed: parseStoredSections(readStored(SECTIONS_STORAGE_KEY)),
  homeClosed: parseStoredOpenFolders(readStored(HOME_CLOSED_STORAGE_KEY)),
  runs: {},
  setFolders: (folders) => set({ folders }),
  setOpen: (name, open) => {
    const key = folderKey(name);
    if (get().open.has(key) === open) return;
    const next = new Set(get().open);
    if (open) next.add(key);
    else next.delete(key);
    writeStored(OPEN_STORAGE_KEY, next);
    set({ open: next });
  },
  toggleOpen: (name) => get().setOpen(name, !get().open.has(folderKey(name))),
  renameOpen: (from, to) => {
    const { open, homeClosed } = get();
    if (open.has(folderKey(from))) {
      const next = new Set(open);
      next.delete(folderKey(from));
      next.add(folderKey(to));
      writeStored(OPEN_STORAGE_KEY, next);
      set({ open: next });
    }
    if (homeClosed.has(folderKey(from))) {
      const next = new Set(homeClosed);
      next.delete(folderKey(from));
      next.add(folderKey(to));
      writeStored(HOME_CLOSED_STORAGE_KEY, next);
      set({ homeClosed: next });
    }
  },
  setCollapsed: (section, collapsed) => {
    if (get().collapsed.has(section) === collapsed) return;
    const next = new Set(get().collapsed);
    if (collapsed) next.add(section);
    else next.delete(section);
    writeStored(SECTIONS_STORAGE_KEY, next);
    set({ collapsed: next });
  },
  toggleCollapsed: (section) => get().setCollapsed(section, !get().collapsed.has(section)),
  toggleHomeClosed: (name) => {
    const key = homeGroupKey(name);
    const next = new Set(get().homeClosed);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    writeStored(HOME_CLOSED_STORAGE_KEY, next);
    set({ homeClosed: next });
  },
  setRuns: (states) => set((current) => {
    const runs = Object.fromEntries(states.filter((state) => !state.finished).map((state) => [folderKey(state.folder), state]));
    return JSON.stringify(runs) === JSON.stringify(current.runs) ? current : { runs };
  }),
}));

export function refreshFlowFolders(): void {
  void flowFolderApi.list().then((folders) => useFlowFolderStore.getState().setFolders(folders), () => undefined);
}

let listening = false;

export function initFlowFolderStore(): void {
  refreshFlowFolders();
  if (listening) return;
  listening = true;
  flowFolderApi.onChanged((folders) => useFlowFolderStore.getState().setFolders(folders));
  void flowFolderApi.listRuns().then((states) => useFlowFolderStore.getState().setRuns(states), () => undefined);
  flowFolderApi.onRunsChanged((states) => useFlowFolderStore.getState().setRuns(states));
}
