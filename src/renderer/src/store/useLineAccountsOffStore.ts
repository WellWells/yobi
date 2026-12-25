import { create } from 'zustand';

interface LineAccountsOffState {
  off: string[];
  setOff: (accounts: string[]) => void;
}

export const useLineAccountsOffStore = create<LineAccountsOffState>((set) => ({
  off: [],
  setOff: (off) => set({ off }),
}));

let listening = false;

export function followLineAccountsOff(): void {
  if (listening) return;
  const api = window.electronAPI;
  if (!api?.getLineAccountsOff || !api.onLineAccountsOff) return;
  listening = true;
  const { setOff } = useLineAccountsOffStore.getState();
  api.onLineAccountsOff((accounts) => setOff(accounts));
  void api.getLineAccountsOff().then(setOff).catch(() => undefined);
}
