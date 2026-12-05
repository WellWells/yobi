import { create } from 'zustand';
import type { AgentConfirmChoice, AgentConfirmPayload } from '../../../shared/types';
import { windowApi } from '../api/electronApi';
import type { PendingTurn } from './appStore';
import { NEW_CONVERSATION_KEY } from './appStore';

interface AgentConfirmState {
  queue: AgentConfirmPayload[];
  inline: Record<string, number>;
  add: (payload: AgentConfirmPayload) => void;
  dismiss: (id: string) => void;
  respond: (id: string, choice: AgentConfirmChoice) => void;
  showInline: (id: string) => () => void;
}

export const useAgentConfirmStore = create<AgentConfirmState>((set, get) => ({
  queue: [],
  inline: {},
  add: (payload) => set((state) => (state.queue.some((item) => item.id === payload.id)
    ? state
    : { queue: [...state.queue, payload] })),
  dismiss: (id) => set((state) => (state.queue.some((item) => item.id === id)
    ? { queue: state.queue.filter((item) => item.id !== id) }
    : state)),
  respond: (id, choice) => {
    if (!get().queue.some((item) => item.id === id)) return;
    set((state) => ({ queue: state.queue.filter((item) => item.id !== id) }));
    windowApi.respondAgentConfirm(id, choice);
  },
  showInline: (id) => {
    set((state) => ({ inline: { ...state.inline, [id]: (state.inline[id] ?? 0) + 1 } }));
    return () => set((state) => {
      const left = (state.inline[id] ?? 1) - 1;
      const rest = Object.fromEntries(Object.entries(state.inline).filter(([key]) => key !== id));
      return { inline: left > 0 ? { ...rest, [id]: left } : rest };
    });
  },
}));

export function conversationOfRun(pendingTurns: Readonly<Record<string, readonly PendingTurn[]>>, runId: string | undefined): string | null {
  if (!runId) return null;
  for (const [path, turns] of Object.entries(pendingTurns)) {
    if (turns.some((turn) => turn.runId === runId)) return path;
  }
  return null;
}

export interface ConfirmScreen {
  chatShown: boolean;
  rowsShown: boolean;
  pendingTurns: Readonly<Record<string, readonly PendingTurn[]>>;
  inline: Readonly<Record<string, number>>;
}

export type ConfirmPlace = 'inline' | 'row' | 'modal';

export function confirmPlace(request: AgentConfirmPayload, screen: ConfirmScreen): ConfirmPlace {
  if (!screen.chatShown) return 'modal';
  if (screen.inline[request.id]) return 'inline';
  const path = conversationOfRun(screen.pendingTurns, request.runId);
  return screen.rowsShown && path !== null && path !== NEW_CONVERSATION_KEY ? 'row' : 'modal';
}

export function modalRequest(queue: readonly AgentConfirmPayload[], screen: ConfirmScreen): AgentConfirmPayload | undefined {
  const places = queue.map((request) => confirmPlace(request, screen));
  if (places.includes('inline')) return undefined;
  return queue[places.indexOf('modal')];
}

export function awaitingConversations(
  queue: readonly AgentConfirmPayload[],
  pendingTurns: Readonly<Record<string, readonly PendingTurn[]>>,
): ReadonlySet<string> {
  const paths = new Set<string>();
  for (const request of queue) {
    const path = conversationOfRun(pendingTurns, request.runId);
    if (path) paths.add(path);
  }
  return paths;
}
