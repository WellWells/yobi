import { create } from 'zustand';
import type { WritingAction, WritingContext } from '../../../shared/writingTools';
import type { SourceRange } from '../utils/markdownBlocks';

export type RewriteTarget =
  | {
    kind: 'file';
    path: string;
    turnIndex: number;
    response: string;
    range: SourceRange | null;
    insertAt: number | null;
  }
  | {
    kind: 'draft';
    path: string;
    turnIndex: number;
    original: string;
    range: SourceRange;
  };

export interface RewriteJob {
  id: string;
  action: WritingAction;
  instruction: string;
  providerUrl: string;
  text: string;
  context: WritingContext;
  target: RewriteTarget;
  status: 'waiting' | 'running' | 'done' | 'error';
  result: string;
  error: string;
}

export function rewriteBusy(job: RewriteJob | null): boolean {
  return job !== null && (job.status === 'waiting' || job.status === 'running');
}

interface WritingToolsState {
  job: RewriteJob | null;
  modelUrl: string;
  modelChosen: boolean;
  anchor: HTMLElement | null;
  quote: ((text: string) => void) | null;
  setJob: (job: RewriteJob | null, anchor?: HTMLElement | null) => void;
  patchJob: (id: string, patch: Partial<RewriteJob>) => void;
  setModelUrl: (url: string) => void;
  chooseModel: (url: string) => void;
  setQuote: (quote: ((text: string) => void) | null) => void;
}

export const useWritingToolsStore = create<WritingToolsState>((set) => ({
  job: null,
  modelUrl: '',
  modelChosen: false,
  anchor: null,
  quote: null,
  setJob: (job, anchor = null) => set({ job, anchor: job ? anchor : null }),
  patchJob: (id, patch) => set((state) => (state.job?.id === id ? { job: { ...state.job, ...patch } } : state)),
  setModelUrl: (modelUrl) => set({ modelUrl }),
  chooseModel: (modelUrl) => set({ modelUrl, modelChosen: true }),
  setQuote: (quote) => set({ quote }),
}));
