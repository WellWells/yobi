import { create } from 'zustand';
import type { AgentConfirmChoice, AgentConfirmPayload } from '../../../shared/types';
import { windowApi } from '../api/electronApi';
import type { PendingTurn } from './appStore';
import { NEW_CONVERSATION_KEY } from './appStore';

/*
 * The confirmations main is waiting on, oldest first. Each is shown in one place (`confirmPlace`):
 * inside its run's turn when that conversation is open, as a mark on the sidebar row when another
 * conversation is, and as the modal everywhere else (another view, the rows out of sight, a request
 * no turn on screen belongs to).
 */

interface AgentConfirmState {
  queue: AgentConfirmPayload[];
  /** Requests drawn inside a turn right now, counted per id (`AgentConfirmInline` mounts and unmounts). */
  inline: Record<string, number>;
  add: (payload: AgentConfirmPayload) => void;
  /** Main settled it itself (timeout, run stopped): it comes down wherever it is shown. */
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
    // Answered once: a second click (the card and the modal, or a double click) finds nothing.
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

/** The conversation whose pending turn belongs to `runId` (`''` for a new chat not yet saved), or null. */
export function conversationOfRun(pendingTurns: Readonly<Record<string, readonly PendingTurn[]>>, runId: string | undefined): string | null {
  if (!runId) return null;
  for (const [path, turns] of Object.entries(pendingTurns)) {
    if (turns.some((turn) => turn.runId === runId)) return path;
  }
  return null;
}

export interface ConfirmScreen {
  /** The chat is the view on screen (not flows, not settings over it). */
  chatShown: boolean;
  /** The sidebar's conversation rows are on screen: wide window, sidebar not folded. */
  rowsShown: boolean;
  pendingTurns: Readonly<Record<string, readonly PendingTurn[]>>;
  inline: Readonly<Record<string, number>>;
}

export type ConfirmPlace = 'inline' | 'row' | 'modal';

export function confirmPlace(request: AgentConfirmPayload, screen: ConfirmScreen): ConfirmPlace {
  if (!screen.chatShown) return 'modal';
  if (screen.inline[request.id]) return 'inline';
  const path = conversationOfRun(screen.pendingTurns, request.runId);
  // A new chat has no row to mark; it is the one on screen or it is nowhere.
  return screen.rowsShown && path !== null && path !== NEW_CONVERSATION_KEY ? 'row' : 'modal';
}

/**
 * The request the modal shows, if any: the oldest one with nowhere else to be, and none while a
 * card is open in the conversation (the modal's backdrop would cover the card being read).
 */
export function modalRequest(queue: readonly AgentConfirmPayload[], screen: ConfirmScreen): AgentConfirmPayload | undefined {
  const places = queue.map((request) => confirmPlace(request, screen));
  if (places.includes('inline')) return undefined;
  return queue[places.indexOf('modal')];
}

/** Saved conversations with a run waiting for the user's OK, for the sidebar's mark. */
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
