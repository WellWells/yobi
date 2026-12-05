import { create } from 'zustand';

interface LinePcState {
  off: boolean;
  setOff: (off: boolean) => void;
}

export const useLinePcStore = create<LinePcState>((set) => ({
  off: false,
  setOff: (off) => set({ off }),
}));

let listening = false;

export function followLinePc(): void {
  if (listening) return;
  const api = window.electronAPI;
  if (!api?.getLinePcInUse || !api.onLinePcInUse) return;
  listening = true;
  const { setOff } = useLinePcStore.getState();
  api.onLinePcInUse((inUse) => setOff(!inUse));
  void api.getLinePcInUse().then((inUse) => setOff(!inUse)).catch(() => undefined);
}
