import { create } from 'zustand';

interface SidebarDrawerState {
  open: boolean;
  setOpen: (open: boolean) => void;
  close: () => void;
  toggle: () => void;
}

export const useSidebarDrawerStore = create<SidebarDrawerState>((set, get) => ({
  open: false,
  setOpen: (open) => {
    if (get().open !== open) set({ open });
  },
  close: () => get().setOpen(false),
  toggle: () => get().setOpen(!get().open),
}));

export function closeSidebarDrawer(): void {
  useSidebarDrawerStore.getState().close();
}
