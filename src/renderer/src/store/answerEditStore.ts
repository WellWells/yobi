import { create } from 'zustand';

export interface AnswerDraft {
  text: string;
  base: string;
  conflict: boolean;
  saving: boolean;
  focus?: number;
}

export interface SavedAnswerEdit {
  path: string;
  turnIndex: number;
  before: string;
  beforeEditedAt: string | null;
  turnCount: number;
}

interface AnswerEditState {
  drafts: Record<string, AnswerDraft>;
  saved: SavedAnswerEdit | null;
  start: (path: string, turnIndex: number, response: string, focus?: number) => void;
  update: (path: string, turnIndex: number, patch: Partial<AnswerDraft>) => void;
  discard: (path: string, turnIndex: number) => void;
  setSaved: (saved: SavedAnswerEdit | null) => void;
}

export function draftKey(path: string, turnIndex: number): string {
  return `${turnIndex}\u0000${path}`;
}

export const useAnswerEditStore = create<AnswerEditState>((set) => ({
  drafts: {},
  saved: null,
  start: (path, turnIndex, response, focus) => set((state) => {
    const key = draftKey(path, turnIndex);
    const open = state.drafts[key];
    if (open) {
      return focus === undefined ? state : { drafts: { ...state.drafts, [key]: { ...open, focus } } };
    }
    return {
      drafts: {
        ...state.drafts,
        [key]: { text: response, base: response, conflict: false, saving: false, ...(focus === undefined ? {} : { focus }) },
      },
      saved: null,
    };
  }),
  update: (path, turnIndex, patch) => set((state) => {
    const key = draftKey(path, turnIndex);
    const draft = state.drafts[key];
    return draft ? { drafts: { ...state.drafts, [key]: { ...draft, ...patch } } } : state;
  }),
  discard: (path, turnIndex) => set((state) => {
    const key = draftKey(path, turnIndex);
    if (!state.drafts[key]) return state;
    const { [key]: _dropped, ...drafts } = state.drafts;
    return { drafts };
  }),
  setSaved: (saved) => set({ saved }),
}));
