import { create } from 'zustand';
import { isSidebarSectionKey } from '../utils/timeGroups';
import type { SidebarSectionKey } from '../utils/timeGroups';
import { clampSidebarWidth, parseSidebarWidth } from '../components/sidebarWidth';

export const SECTIONS_COLLAPSED_STORAGE_KEY = 'yobi-sidebar-sections-collapsed';
export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'yobi-sidebar-collapsed';
export const SIDEBAR_WIDTH_STORAGE_KEY = 'yobi-sidebar-width';

export function parseStoredSections(raw: string | null): Set<SidebarSectionKey> {
  if (!raw) return new Set();
  try {
    const parsed: unknown = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter(isSidebarSectionKey) : []);
  } catch {
    return new Set();
  }
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
  }
}

interface SidebarLayoutState {
  collapsedSections: ReadonlySet<SidebarSectionKey>;
  collapsed: boolean;
  width: number;
  providerFilter: string | null;
  setSectionCollapsed: (key: SidebarSectionKey, collapsed: boolean) => void;
  toggleSection: (key: SidebarSectionKey) => void;
  setCollapsed: (collapsed: boolean) => void;
  toggleCollapsed: () => void;
  setWidth: (width: number) => void;
  setProviderFilter: (provider: string | null) => void;
}

export const useSidebarLayoutStore = create<SidebarLayoutState>((set, get) => ({
  collapsedSections: parseStoredSections(read(SECTIONS_COLLAPSED_STORAGE_KEY)),
  collapsed: read(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true',
  width: parseSidebarWidth(read(SIDEBAR_WIDTH_STORAGE_KEY)),
  providerFilter: null,
  setSectionCollapsed: (key, collapsed) => {
    if (get().collapsedSections.has(key) === collapsed) return;
    const next = new Set(get().collapsedSections);
    if (collapsed) next.add(key);
    else next.delete(key);
    write(SECTIONS_COLLAPSED_STORAGE_KEY, JSON.stringify([...next]));
    set({ collapsedSections: next });
  },
  toggleSection: (key) => get().setSectionCollapsed(key, !get().collapsedSections.has(key)),
  setCollapsed: (collapsed) => {
    if (get().collapsed === collapsed) return;
    write(SIDEBAR_COLLAPSED_STORAGE_KEY, String(collapsed));
    set({ collapsed });
  },
  toggleCollapsed: () => get().setCollapsed(!get().collapsed),
  setWidth: (width) => {
    const next = clampSidebarWidth(width);
    if (get().width === next) return;
    write(SIDEBAR_WIDTH_STORAGE_KEY, String(next));
    set({ width: next });
  },
  setProviderFilter: (provider) => set({ providerFilter: provider }),
}));
