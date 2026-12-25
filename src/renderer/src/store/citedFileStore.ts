import { create } from 'zustand';
import { parseKbCitationUrl } from '../../../shared/knowledgeBase';

export interface CitedFile {
  kbId: string;
  rel: string;
}

interface CitedFileState {
  cited: CitedFile | null;
  open: (url: string) => void;
  dismiss: () => void;
  clear: () => void;
}

let openedFrom: Element | null = null;

export const useCitedFileStore = create<CitedFileState>((set) => ({
  cited: null,
  open: (url) => {
    const cited = parseKbCitationUrl(url);
    if (!cited) return;
    openedFrom = document.activeElement;
    set({ cited });
  },
  dismiss: () => {
    const link = openedFrom;
    openedFrom = null;
    set({ cited: null });
    requestAnimationFrame(() => {
      if (link instanceof HTMLElement && link.isConnected) link.focus({ preventScroll: true });
    });
  },
  clear: () => {
    openedFrom = null;
    set((state) => (state.cited ? { cited: null } : state));
  },
}));

export function openCitedFile(url: string): void {
  useCitedFileStore.getState().open(url);
}
