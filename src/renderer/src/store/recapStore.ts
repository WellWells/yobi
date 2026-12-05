import { create } from 'zustand';
import { INITIAL_RECAP_STATE, reduceRecap, type RecapEvent, type RecapState } from '../utils/recapState';

interface RecapStore {
  state: RecapState;
  dispatch: (event: RecapEvent) => void;
}

export const useRecapStore = create<RecapStore>((set) => ({
  state: INITIAL_RECAP_STATE,
  dispatch: (event) => set((store) => ({ state: reduceRecap(store.state, event) })),
}));

export function noteConversationOpened(path: string): void {
  useRecapStore.getState().dispatch({ kind: 'opened', path });
}
