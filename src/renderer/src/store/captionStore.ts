import { useEffect } from 'react';
import { create } from 'zustand';
import type { View } from './appStore';

interface CaptionState {
  narrowIn: readonly View[];
}

export const useCaptionStore = create<CaptionState>(() => ({ narrowIn: [] }));

export function holdNarrowCaptionPane(view: View): () => void {
  useCaptionStore.setState((s) => ({ narrowIn: [...s.narrowIn, view] }));
  return () => useCaptionStore.setState((s) => {
    const at = s.narrowIn.indexOf(view);
    return { narrowIn: at < 0 ? s.narrowIn : [...s.narrowIn.slice(0, at), ...s.narrowIn.slice(at + 1)] };
  });
}

export function useNarrowCaptionPane(view: View): void {
  useEffect(() => holdNarrowCaptionPane(view), [view]);
}
