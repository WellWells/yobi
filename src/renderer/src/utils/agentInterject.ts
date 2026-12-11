import { NEW_CONVERSATION_KEY, useAppStore, type PendingTurn } from '../store/appStore';
import { useAgentRunStore } from '../store/useAgentRunStore';
import { agentApi } from '../api/electronApi';

export function interjectTarget(turn: PendingTurn | undefined, hasAttachments: boolean): string | null {
  if (hasAttachments || !turn?.runId || turn.shell) return null;
  return turn.runId;
}

export function openConversationRun(hasAttachments: boolean): string | null {
  const state = useAppStore.getState();
  return interjectTarget(state.pendingTurns[state.selectedFile?.path ?? NEW_CONVERSATION_KEY]?.at(-1), hasAttachments);
}

export async function interject(runId: string, text: string): Promise<boolean> {
  const taken = await agentApi.note(runId, text).catch(() => false);
  if (taken) useAgentRunStore.getState().addNote(runId, text.trim());
  return taken;
}

export function sendOrInterject(text: string, hasAttachments: boolean, send: () => void): void {
  const runId = openConversationRun(hasAttachments);
  if (!runId || !text.trim()) {
    send();
    return;
  }
  void interject(runId, text).then((taken) => {
    if (!taken) send();
  });
}
