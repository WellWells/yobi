import { create } from 'zustand';

interface WatchMissingState {
  missing: string[];
  setMissing: (flowIds: string[]) => void;
}

export const useWatchMissingStore = create<WatchMissingState>((set) => ({
  missing: [],
  setMissing: (missing) => set({ missing }),
}));

let listening = false;

export function followWatchMissing(): void {
  if (listening) return;
  const api = window.electronAPI;
  if (!api?.getWatchMissing || !api.onWatchMissing) return;
  listening = true;
  const { setMissing } = useWatchMissingStore.getState();
  api.onWatchMissing((flowIds) => setMissing(flowIds));
  void api.getWatchMissing().then(setMissing).catch(() => undefined);
}
