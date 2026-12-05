import { create } from 'zustand';
import type { AssistChangeList } from '../../../shared/flowAssist';
import type { FlowBuildIssue, FlowDefinition } from '../../../shared/types';

export type AssistJobKind = 'edit' | 'explain' | 'names' | 'keys';

export interface AssistNameRow {
  stepId: string;
  index: number;
  before: string;
  name: string;
}

export interface AssistKeyRow {
  stepId: string;
  index: number;
  stepName: string;
  before: string;
  key: string;
  references: number;
}

export type AssistResult =
  | { kind: 'proposal'; change: string; flow: FlowDefinition; issues: FlowBuildIssue[]; paused: boolean; changes: AssistChangeList; base: string }
  | { kind: 'questions'; change: string; questions: string[] }
  | { kind: 'unchanged'; change: string }
  | { kind: 'explain'; markdown: string }
  | { kind: 'names'; rows: AssistNameRow[]; skipped: number }
  | { kind: 'keys'; rows: AssistKeyRow[]; skipped: number }
  | { kind: 'applied'; what: 'edit' | 'names' | 'keys'; count: number }
  | { kind: 'error'; message: string; retry: AssistRetry | null };

export type AssistRetry =
  | { kind: 'edit'; change: string }
  | { kind: 'explain' }
  | { kind: 'names' }
  | { kind: 'keys' };

export interface AssistThread {
  job: { kind: AssistJobKind; id: string } | null;
  result: AssistResult | null;
}

export type OutlineTab = 'steps' | 'assist';

interface FlowAssistState {
  threads: Record<string, AssistThread | undefined>;
  tab: OutlineTab;
  focusInput: number;
  modelUrl: string;
  setModelUrl: (url: string) => void;
  setTab: (tab: OutlineTab) => void;
  requestInputFocus: () => void;
  patch: (flowId: string, patch: Partial<AssistThread>) => void;
  clear: (flowId: string) => void;
}

export const EMPTY_THREAD: AssistThread = { job: null, result: null };

export function threadOf(threads: FlowAssistState['threads'], flowId: string): AssistThread {
  return threads[flowId] ?? EMPTY_THREAD;
}

export const useFlowAssistStore = create<FlowAssistState>((set) => ({
  threads: {},
  tab: 'steps',
  focusInput: 0,
  modelUrl: '',
  setModelUrl: (modelUrl) => set({ modelUrl }),
  setTab: (tab) => set({ tab }),
  requestInputFocus: () => set((state) => ({ focusInput: state.focusInput + 1 })),
  patch: (flowId, patch) => set((state) => ({
    threads: { ...state.threads, [flowId]: { ...threadOf(state.threads, flowId), ...patch } },
  })),
  clear: (flowId) => set((state) => {
    if (!state.threads[flowId]) return state;
    const threads = { ...state.threads };
    delete threads[flowId];
    return { threads };
  }),
}));
