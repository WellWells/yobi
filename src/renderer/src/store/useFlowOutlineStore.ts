import { create } from 'zustand';
import { parseOutlineWidth } from '../views/flow/outline/outlineWidth';
import type { FindStop, FindTarget } from '../views/flow/flowFind';

export const OUTLINE_OPEN_KEY = 'flow.outline.open';
export const OUTLINE_WIDTH_KEY = 'flow.outline.width';

function readWidth(): number {
  try {
    return parseOutlineWidth(globalThis.localStorage?.getItem(OUTLINE_WIDTH_KEY) ?? null);
  } catch {
    return parseOutlineWidth(null);
  }
}

function readOpen(): boolean {
  try {
    return globalThis.localStorage?.getItem(OUTLINE_OPEN_KEY) !== 'false';
  } catch {
    return true;
  }
}

export interface FindRequest {
  flowId: string;
  target: FindTarget;
  query: string;
  stops?: number;
}

export interface FindAt extends FindStop {
  of?: number;
}

export interface FlowFindState {
  flowId: string;
  query: string;
  at: FindAt | null;
}

interface FlowOutlineState {
  open: boolean;
  width: number;
  drawerOpen: boolean;
  selected: Record<string, string | undefined>;
  folded: Record<string, readonly string[] | undefined>;
  editorFolded: Record<string, readonly string[] | undefined>;
  openGuards: Record<string, readonly string[] | undefined>;
  focusSearch: number;
  find: FindRequest | null;
  search: FlowFindState | null;
  setOpen: (open: boolean) => void;
  setWidth: (width: number) => void;
  setDrawerOpen: (open: boolean) => void;
  select: (flowId: string, stepId: string | undefined) => void;
  toggleFold: (flowId: string, stepId: string) => void;
  unfold: (flowId: string, stepIds: readonly string[]) => void;
  toggleEditorFold: (flowId: string, stepId: string) => void;
  unfoldEditor: (flowId: string, stepIds: readonly string[]) => void;
  toggleGuard: (flowId: string, stepId: string) => void;
  openGuardsOf: (flowId: string, stepIds: readonly string[]) => void;
  requestSearchFocus: () => void;
  requestFind: (request: FindRequest) => void;
  clearFind: () => void;
  setSearchQuery: (flowId: string, query: string) => void;
  setSearchAt: (flowId: string, at: FindAt | null) => void;
  keepSearchOf: (flowId: string) => void;
  prune: (flowId: string, stepIds: ReadonlySet<string>) => void;
}

export const useFlowOutlineStore = create<FlowOutlineState>((set) => ({
  open: readOpen(),
  width: readWidth(),
  drawerOpen: false,
  selected: {},
  folded: {},
  editorFolded: {},
  openGuards: {},
  focusSearch: 0,
  find: null,
  search: null,
  setOpen: (open) => {
    try { globalThis.localStorage?.setItem(OUTLINE_OPEN_KEY, String(open)); } catch { }
    set({ open });
  },
  setWidth: (value) => {
    const width = parseOutlineWidth(String(value));
    try { globalThis.localStorage?.setItem(OUTLINE_WIDTH_KEY, String(width)); } catch { }
    set({ width });
  },
  setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
  select: (flowId, stepId) => set((state) => (
    state.selected[flowId] === stepId ? state : { selected: { ...state.selected, [flowId]: stepId } }
  )),
  toggleFold: (flowId, stepId) => set((state) => ({ folded: toggled(state.folded, flowId, stepId) })),
  unfold: (flowId, stepIds) => set((state) => {
    const next = without(state.folded, flowId, stepIds);
    return next === state.folded ? state : { folded: next };
  }),
  toggleEditorFold: (flowId, stepId) => set((state) => ({ editorFolded: toggled(state.editorFolded, flowId, stepId) })),
  unfoldEditor: (flowId, stepIds) => set((state) => {
    const next = without(state.editorFolded, flowId, stepIds);
    return next === state.editorFolded ? state : { editorFolded: next };
  }),
  toggleGuard: (flowId, stepId) => set((state) => ({ openGuards: toggled(state.openGuards, flowId, stepId) })),
  openGuardsOf: (flowId, stepIds) => set((state) => {
    const current = state.openGuards[flowId] ?? [];
    const added = stepIds.filter((id) => !current.includes(id));
    return added.length === 0 ? state : { openGuards: { ...state.openGuards, [flowId]: [...current, ...added] } };
  }),
  requestSearchFocus: () => set((state) => ({ focusSearch: state.focusSearch + 1 })),
  requestFind: (request) => set({
    find: { ...request },
    search: { flowId: request.flowId, query: request.query, at: { target: request.target, nth: 0, of: request.stops } },
  }),
  clearFind: () => set((state) => (state.find ? { find: null } : state)),
  setSearchQuery: (flowId, query) => set((state) => (
    state.search?.flowId === flowId && state.search.query === query && !state.search.at ? state : { search: { flowId, query, at: null } }
  )),
  setSearchAt: (flowId, at) => set((state) => (
    state.search?.flowId === flowId ? { search: { ...state.search, at } } : state
  )),
  keepSearchOf: (flowId) => set((state) => (state.search && state.search.flowId !== flowId ? { search: null } : state)),
  prune: (flowId, stepIds) => set((state) => {
    const selected = state.selected[flowId];
    const keepSelection = !selected || stepIds.has(selected);
    const gone = (map: Record<string, readonly string[] | undefined>): string[] => (map[flowId] ?? []).filter((id) => !stepIds.has(id));
    const folded = without(state.folded, flowId, gone(state.folded));
    const editorFolded = without(state.editorFolded, flowId, gone(state.editorFolded));
    const openGuards = without(state.openGuards, flowId, gone(state.openGuards));
    if (keepSelection && folded === state.folded && editorFolded === state.editorFolded && openGuards === state.openGuards) return state;
    return {
      selected: keepSelection ? state.selected : { ...state.selected, [flowId]: undefined },
      folded,
      editorFolded,
      openGuards,
    };
  }),
}));

type FoldMap = Record<string, readonly string[] | undefined>;

function toggled(map: FoldMap, flowId: string, stepId: string): FoldMap {
  const current = map[flowId] ?? [];
  const next = current.includes(stepId) ? current.filter((id) => id !== stepId) : [...current, stepId];
  return { ...map, [flowId]: next };
}

function without(map: FoldMap, flowId: string, stepIds: readonly string[]): FoldMap {
  const current = map[flowId] ?? [];
  if (!stepIds.some((id) => current.includes(id))) return map;
  return { ...map, [flowId]: current.filter((id) => !stepIds.includes(id)) };
}
