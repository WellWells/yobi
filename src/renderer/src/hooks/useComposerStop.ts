import { useCallback } from 'react';
import { NEW_CONVERSATION_KEY, useAppStore } from '../store/appStore';
import { agentApi, flowApi, promptApi, shellApi } from '../api/electronApi';
import { markSendStopped, stopTargetFor } from '../utils/stoppedSends';
import type { StopTarget } from '../utils/stoppedSends';

function sendStop(target: StopTarget): Promise<boolean> {
  switch (target.kind) {
    case 'shell': return shellApi.stop(target.sendId);
    case 'agent': return agentApi.cancel(target.runId, true);
    case 'command': return flowApi.stopChatCommand(target.sendId);
    case 'chat': return promptApi.stop(target.sendId);
  }
}

export function useComposerStop(): (() => void) | undefined {
  const newest = useAppStore((s) => s.pendingTurns[s.selectedFile?.path ?? NEW_CONVERSATION_KEY]?.at(-1));
  const target = stopTargetFor(newest);
  const kind = target?.kind;
  const sendId = target?.sendId;
  const runId = target?.kind === 'agent' ? target.runId : undefined;

  const stop = useCallback((): void => {
    if (!kind || !sendId) return;
    const named = (kind === 'agent' ? { kind, sendId, runId: runId ?? '' } : { kind, sendId }) as StopTarget;
    if (kind !== 'shell') markSendStopped(sendId);
    void sendStop(named).catch(() => false);
  }, [kind, sendId, runId]);

  return target ? stop : undefined;
}
