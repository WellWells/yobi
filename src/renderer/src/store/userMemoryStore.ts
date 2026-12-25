import { create } from 'zustand';
import { userMemoryApi } from '../api/electronApi';
import type { UserMemorySnapshot } from '../../../shared/userMemory';

export interface MemoryCurateRequest {
  focus: string;
}

interface UserMemoryStoreState {
  snapshot: UserMemorySnapshot | null;
  curateRequest: MemoryCurateRequest | null;
  draft: string;
  setDraft: (draft: string) => void;
  initialize: () => void;
  apply: (snapshot: UserMemorySnapshot) => void;
  requestCurate: (focus: string) => void;
  clearCurateRequest: () => void;
}

let listenersInitialized = false;
let listenerCleanup: (() => void) | null = null;

export const useUserMemoryStore = create<UserMemoryStoreState>((set) => ({
  snapshot: null,
  curateRequest: null,
  draft: '',
  setDraft: (draft) => set({ draft }),

  initialize: () => {
    if (listenersInitialized) return;
    listenersInitialized = true;
    listenerCleanup = userMemoryApi.onChanged((snapshot) => set({ snapshot }));
    void userMemoryApi.get().then((snapshot) => set({ snapshot })).catch(() => {});
  },

  apply: (snapshot) => set({ snapshot }),

  requestCurate: (focus) => set({ curateRequest: { focus } }),

  clearCurateRequest: () => set({ curateRequest: null }),
}));

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    listenerCleanup?.();
    listenerCleanup = null;
    listenersInitialized = false;
  });
}
