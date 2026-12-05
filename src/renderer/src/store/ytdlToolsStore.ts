import { useEffect } from 'react';
import { create } from 'zustand';
import { ytdlToolsApi } from '../api/electronApi';
import type { YtdlToolsState } from '../../../shared/ytdl';

interface YtdlToolsStore {
  state: YtdlToolsState | null;
  dialogOpen: boolean;
  initialize: () => void;
  openDialog: () => void;
  closeDialog: () => void;
  install: () => Promise<void>;
  promptIfMissing: () => Promise<void>;
}

let listenersInitialized = false;
let listenerCleanup: (() => void) | null = null;

export const useYtdlToolsStore = create<YtdlToolsStore>((set, get) => ({
  state: null,
  dialogOpen: false,

  initialize: () => {
    if (listenersInitialized) return;
    listenersInitialized = true;
    listenerCleanup = ytdlToolsApi.onState((state) => set({ state }));
    void ytdlToolsApi.get().then((state) => set({ state })).catch(() => {});
  },

  openDialog: () => set({ dialogOpen: true }),
  closeDialog: () => set({ dialogOpen: false }),

  install: async () => {
    const state = await ytdlToolsApi.install();
    set({ state });
  },

  promptIfMissing: async () => {
    get().initialize();
    const state = await ytdlToolsApi.get();
    set({ state });
    if (!ytdlToolsUsable(state)) set({ dialogOpen: true });
  },
}));

export function useYtdlToolsState(): YtdlToolsState | null {
  useEffect(() => useYtdlToolsStore.getState().initialize(), []);
  return useYtdlToolsStore((s) => s.state);
}

export function ytdlToolsUsable(state: YtdlToolsState | null): boolean {
  return state?.status === 'ready' || state?.status === 'custom';
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    listenerCleanup?.();
    listenerCleanup = null;
    listenersInitialized = false;
  });
}
