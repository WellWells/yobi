import { create } from 'zustand';
import type { AppliedSpot, AssistantQuestion, PlacedEdit, UnplacedEdit } from '../../../shared/docAssistant';

export type AssistantEditState = 'pending' | 'applied' | 'skipped' | 'reverted' | 'stale';

export interface AssistantEditCard extends PlacedEdit {
  id: string;
  state: AssistantEditState;
  heading: string;
  applied?: AppliedSpot;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  quote?: string;
  ask?: AssistantQuestion | null;
  edits?: AssistantEditCard[];
  unplaced?: UnplacedEdit[];
}

export interface AssistantJob {
  requestId: string;
  phase: 'waiting' | 'running' | 'retrying';
  attempt: number;
}

export interface AssistantSelection {
  text: string;
  source: string | null;
}

export interface AssistantThread {
  messages: AssistantMessage[];
  job: AssistantJob | null;
  error: { message: string; retry: string } | null;
  selection: AssistantSelection | null;
}

const EMPTY: AssistantThread = { messages: [], job: null, error: null, selection: null };

const OPEN_KEY = 'yobi-doc-assistant-open';
const WIDTH_KEY = 'yobi-doc-assistant-width';
export const ASSISTANT_WIDTH_MIN = 300;
export const ASSISTANT_WIDTH_MAX = 640;
const ASSISTANT_WIDTH_DEFAULT = 380;

function readOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) !== '0';
  } catch {
    return true;
  }
}

function readWidth(): number {
  try {
    const value = Number(localStorage.getItem(WIDTH_KEY));
    return value >= ASSISTANT_WIDTH_MIN && value <= ASSISTANT_WIDTH_MAX ? value : ASSISTANT_WIDTH_DEFAULT;
  } catch {
    return ASSISTANT_WIDTH_DEFAULT;
  }
}

function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
  }
}

interface DocAssistantState {
  threads: Record<string, AssistantThread>;
  open: boolean;
  width: number;
  focusRequested: boolean;
  requestFocus: () => void;
  consumeFocusRequest: () => void;
  setOpen: (open: boolean) => void;
  setWidth: (width: number) => void;
  patch: (path: string, patch: Partial<AssistantThread>) => void;
  addMessage: (path: string, message: AssistantMessage) => void;
  setEditState: (path: string, messageId: string, editIds: readonly string[], state: AssistantEditState, spots?: Record<string, AppliedSpot>) => void;
  clear: (path: string) => void;
}

export function threadOf(threads: Record<string, AssistantThread>, path: string): AssistantThread {
  return threads[path] ?? EMPTY;
}

export const useDocAssistantStore = create<DocAssistantState>((set) => ({
  threads: {},
  open: readOpen(),
  width: readWidth(),
  focusRequested: false,
  requestFocus: () => set({ focusRequested: true }),
  consumeFocusRequest: () => set({ focusRequested: false }),
  setOpen: (open) => {
    remember(OPEN_KEY, open ? '1' : '0');
    set({ open });
  },
  setWidth: (width) => {
    const clamped = Math.round(Math.min(ASSISTANT_WIDTH_MAX, Math.max(ASSISTANT_WIDTH_MIN, width)));
    remember(WIDTH_KEY, String(clamped));
    set({ width: clamped });
  },
  patch: (path, patch) => set((state) => ({
    threads: { ...state.threads, [path]: { ...threadOf(state.threads, path), ...patch } },
  })),
  addMessage: (path, message) => set((state) => {
    const thread = threadOf(state.threads, path);
    return { threads: { ...state.threads, [path]: { ...thread, messages: [...thread.messages, message] } } };
  }),
  setEditState: (path, messageId, editIds, editState, spots) => set((state) => {
    const thread = threadOf(state.threads, path);
    const messages = thread.messages.map((message) => (message.id !== messageId || !message.edits ? message : {
      ...message,
      edits: message.edits.map((edit) => {
        if (!editIds.includes(edit.id)) return edit;
        const spot = spots?.[edit.id];
        return spot ? { ...edit, state: editState, applied: spot } : { ...edit, state: editState };
      }),
    }));
    return { threads: { ...state.threads, [path]: { ...thread, messages } } };
  }),
  clear: (path) => set((state) => {
    const { [path]: _gone, ...rest } = state.threads;
    return { threads: rest };
  }),
}));
