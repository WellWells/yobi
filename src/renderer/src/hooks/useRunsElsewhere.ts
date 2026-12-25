import { useEffect } from 'react';
import type { ChatRun } from '../../../shared/chatRuns';
import { attachmentMetaNames } from '../../../shared/conversationDoc';
import { ipcEvents } from '../api/electronApi';
import { useAppStore, type PendingTurn } from '../store/appStore';
import { consumeSendStopped } from '../utils/stoppedSends';
import { refreshAfterOutputChange } from './useReloadOpenConversation';

const elsewhere = new Set<string>();

function turnOf({ id, kind, prompt, attachments, beganAt }: ChatRun): PendingTurn {
  const names = attachmentMetaNames(attachments ?? []);
  return {
    sendId: id,
    prompt,
    beganAt,
    ...(kind === 'agent' ? { runId: id } : {}),
    ...(kind === 'command' ? { command: true } : {}),
    ...(names.length > 0 ? { attachments: names, attachmentFiles: attachments } : {}),
  };
}

export function showRunsElsewhere(runs: readonly ChatRun[]): void {
  const store = useAppStore.getState();
  const shown = new Set(Object.values(store.pendingTurns).flat().flatMap((turn) => [turn.sendId, turn.runId ?? '']));
  for (const run of runs) {
    if (!run.conversationPath || shown.has(run.id)) continue;
    elsewhere.add(run.id);
    store.addPendingTurn(run.conversationPath, turnOf(run));
  }
  const going = new Set(runs.map(({ id }) => id));
  const ended = [...elsewhere].filter((id) => !going.has(id));
  for (const id of ended) {
    elsewhere.delete(id);
    if (consumeSendStopped(id)) store.giveBackSend(id);
    store.clearPendingTurn(id);
  }
  if (ended.length > 0) void refreshAfterOutputChange();
}

export function useRunsElsewhere(): void {
  useEffect(() => {
    let told = false;
    const unsubscribe = ipcEvents.onChatRuns((runs) => {
      told = true;
      showRunsElsewhere(runs);
    });
    void ipcEvents.getChatRuns().then((runs) => { if (!told) showRunsElsewhere(runs); }).catch(() => undefined);
    return unsubscribe;
  }, []);
}
