import { useEffect } from 'react';
import { create } from 'zustand';
import { managedToolsApi } from '../api/electronApi';
import type { ManagedToolId, ManagedToolState } from '../../../shared/managedTools';

interface ManagedToolsStore {
  states: Partial<Record<ManagedToolId, ManagedToolState>>;
  initialize: () => void;
  refresh: () => Promise<void>;
  apply: (states: readonly ManagedToolState[]) => void;
}

let listenersInitialized = false;
let listenerCleanup: (() => void) | null = null;

export const useManagedToolsStore = create<ManagedToolsStore>((set, get) => ({
  states: {},

  initialize: () => {
    if (listenersInitialized) return;
    listenersInitialized = true;
    listenerCleanup = managedToolsApi.onState((state) => set((s) => ({ states: { ...s.states, [state.id]: state } })));
    void get().refresh();
  },

  refresh: async () => {
    const states = await managedToolsApi.getAll().catch(() => [] as ManagedToolState[]);
    get().apply(states);
  },

  apply: (states) => set((s) => {
    const next = { ...s.states };
    for (const state of states) next[state.id] = state;
    return { states: next };
  }),
}));

export function useManagedToolState(id: ManagedToolId): ManagedToolState | null {
  useEffect(() => useManagedToolsStore.getState().initialize(), []);
  return useManagedToolsStore((s) => s.states[id] ?? null);
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    listenerCleanup?.();
    listenerCleanup = null;
    listenersInitialized = false;
  });
}
