import { create } from 'zustand';
import type { ConfirmReply } from '../../../shared/actionForm';
import type { AgentConfirmChoice, AgentConfirmPayload } from '../../../shared/types';
import { windowApi } from '../api/electronApi';
import { isWebClient } from '../utils/webClient';
import type { PendingTurn } from './appStore';
import { NEW_CONVERSATION_KEY, OVER_TEMP_CHAT_KEY } from './appStore';
import { isEdited, useSendDraftStore } from './sendDraftStore';
import type { SendDraft } from './sendDraftStore';

export type ClosedHow = 'unsent' | 'elsewhere' | 'unsure';

export interface ClosedSend {
  id: string;
  runId?: string;
  how: ClosedHow;
  draft: SendDraft;
}

interface AgentConfirmState {
  queue: AgentConfirmPayload[];
  closed: ClosedSend[];
  inline: Record<string, number>;
  add: (payload: AgentConfirmPayload) => void;
  dismiss: (id: string, answered?: boolean) => void;
  respond: (id: string, choice: AgentConfirmChoice) => void;
  leave: (id: string) => void;
  putAway: (id: string) => void;
  showInline: (id: string) => () => void;
}

const dismissedInFlight = new Map<string, boolean | undefined>();

async function tell(id: string, choice: AgentConfirmChoice): Promise<ConfirmReply | null> {
  try {
    return await windowApi.respondAgentConfirm(id, choice);
  } catch {
    return null;
  }
}

export const useAgentConfirmStore = create<AgentConfirmState>((set, get) => {
  const takeOut = (id: string): AgentConfirmPayload | undefined => {
    const request = get().queue.find((item) => item.id === id);
    if (request) set((state) => ({ queue: state.queue.filter((item) => item.id !== id) }));
    return request;
  };

  const close = (id: string, answered = dismissedInFlight.get(id), pressed = false): void => {
    const draft = useSendDraftStore.getState().drafts[id];
    const request = takeOut(id);
    dismissedInFlight.delete(id);
    useSendDraftStore.getState().drop(id);
    if (!request || !draft || !(pressed || isEdited(draft) || draft.unsure)) return;
    const how = draft.unsure ? 'unsure' : answered ?? isWebClient() ? 'elsewhere' : 'unsent';
    set((state) => ({ closed: [...state.closed, { id, ...(request.runId ? { runId: request.runId } : {}), how, draft }] }));
  };

  const sendForm = async (id: string): Promise<void> => {
    const outcome = await useSendDraftStore.getState().send(id);
    if (outcome === 'sent') {
      const request = takeOut(id);
      dismissedInFlight.delete(id);
      useSendDraftStore.getState().drop(id);
      if (request?.runId) set((state) => ({ closed: state.closed.filter((one) => one.runId !== request.runId) }));
    } else if (outcome === 'gone' || dismissedInFlight.has(id)) close(id, undefined, true);
  };

  const denyUnsure = async (id: string): Promise<void> => {
    const reply = await tell(id, 'deny');
    if (reply === null) useSendDraftStore.getState().offline(id);
    else if (!reply.ok) close(id);
    else {
      takeOut(id);
      useSendDraftStore.getState().drop(id);
      get().putAway(id);
    }
  };

  return {
    queue: [],
    closed: [],
    inline: {},
    add: (payload) => {
      if (get().queue.some((item) => item.id === payload.id)) return;
      if (payload.kind === 'mcp' && payload.form) useSendDraftStore.getState().start(payload.id, payload.form, () => get().dismiss(payload.id));
      set((state) => ({ queue: [...state.queue, payload] }));
    },
    dismiss: (id, answered) => {
      const sending = useSendDraftStore.getState().drafts[id]?.sending === true;
      if (sending && answered !== false) dismissedInFlight.set(id, answered);
      else close(id, answered, sending);
    },
    respond: (id, choice) => {
      if (!get().queue.some((item) => item.id === id)) return;
      const draft = useSendDraftStore.getState().drafts[id];
      if (draft?.sending) return;
      if (draft && choice !== 'deny') {
        void sendForm(id);
        return;
      }
      if (draft?.unsure) {
        void denyUnsure(id);
        return;
      }
      takeOut(id);
      useSendDraftStore.getState().drop(id);
      void tell(id, choice);
    },
    leave: (id) => {
      const draft = useSendDraftStore.getState().drafts[id];
      if (draft?.sending) return;
      if (draft?.unsure) useSendDraftStore.getState().offline(id);
      else if (draft && isEdited(draft)) useSendDraftStore.getState().keep(id);
      else get().respond(id, 'deny');
    },
    putAway: (id) => set((state) => ({ closed: state.closed.filter((one) => one.id !== id) })),
    showInline: (id) => {
      set((state) => ({ inline: { ...state.inline, [id]: (state.inline[id] ?? 0) + 1 } }));
      return () => set((state) => {
        const left = (state.inline[id] ?? 1) - 1;
        const rest = Object.fromEntries(Object.entries(state.inline).filter(([key]) => key !== id));
        return { inline: left > 0 ? { ...rest, [id]: left } : rest };
      });
    },
  };
});

export function conversationOfRun(pendingTurns: Readonly<Record<string, readonly PendingTurn[]>>, runId: string | undefined): string | null {
  if (!runId) return null;
  for (const [path, turns] of Object.entries(pendingTurns)) {
    if (turns.some((turn) => turn.runId === runId)) return path === OVER_TEMP_CHAT_KEY ? NEW_CONVERSATION_KEY : path;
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

export function confirmPlace(request: { id: string; runId?: string }, screen: ConfirmScreen): ConfirmPlace {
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

export function modalClosed(queue: readonly AgentConfirmPayload[], closed: readonly ClosedSend[], screen: ConfirmScreen): ClosedSend | undefined {
  if (queue.some((request) => confirmPlace(request, screen) !== 'row')) return undefined;
  return closed.find((one) => confirmPlace(one, screen) === 'modal');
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
