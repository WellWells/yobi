import { create } from 'zustand';
import { useAppStore } from './appStore';

interface SettingsPlaceState {
  page: string | null;
  setPage: (page: string | null) => void;
  trail: readonly string[];
  closed: number;
  close: () => void;
}

export const useSettingsPlaceStore = create<SettingsPlaceState>((set) => ({
  page: null,
  setPage: (page) => set(page === null ? { page, trail: [] } : { page }),
  trail: [],
  closed: 0,
  close: () => set((s) => ({ page: null, trail: [], closed: s.closed + 1 })),
}));

export function openFromCategory(from: string, category: string): void {
  useSettingsPlaceStore.setState((s) => (s.page === null ? {} : { trail: [...s.trail, from] }));
  useAppStore.getState().openSettingsCategory(category);
}

export function backInSettings(): void {
  const { trail } = useSettingsPlaceStore.getState();
  const from = trail.at(-1);
  if (from !== undefined) {
    useSettingsPlaceStore.setState({ trail: trail.slice(0, -1) });
    useAppStore.getState().openSettingsCategory(from);
    return;
  }
  useAppStore.getState().setView('settings');
  useSettingsPlaceStore.getState().setPage(null);
}
