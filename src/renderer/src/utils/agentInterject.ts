import { useAppStore, type PendingTurn } from '../store/appStore';
import { useAgentRunStore } from '../store/useAgentRunStore';
import { agentApi } from '../api/electronApi';
import { conversationOf, heldFor, sendHeld, sendOrigin, type SendOrigin } from './sendOrigin';

export function interjectTarget(turn: PendingTurn | undefined, hasAttachments: boolean): string | null {
  if (hasAttachments || !turn?.runId || turn.shell) return null;
  return turn.runId;
}

export async function interject(runId: string, text: string): Promise<boolean> {
  const taken = await agentApi.note(runId, text).catch(() => false);
  if (taken) useAgentRunStore.getState().addNote(runId, text.trim());
  return taken;
}

export function sendOrInterject(
  text: string,
  hasAttachments: boolean,
  send: (from: SendOrigin) => void,
  from: SendOrigin = sendOrigin(),
): void {
  const newest = useAppStore.getState().pendingTurns[conversationOf(from)]?.at(-1);
  const runId = interjectTarget(newest, hasAttachments);
  if (!runId || !text.trim()) {
    send(from);
    return;
  }
  void heldFor(from, interject(runId, text)).then((taken) => {
    if (!taken) sendHeld(from, { text, files: [] }, () => { send(from); return true; });
  });
}
