import { useEffect } from 'react';
import type { ConversationDoc } from '../../../shared/conversationDoc';
import { agentApi } from '../api/electronApi';
import { useAgentRunStore, waitingQuestionOf } from '../store/useAgentRunStore';

export function useWaitingQuestion(conversationPath: string, conversation: ConversationDoc | null): void {
  const last = conversation?.turns.at(-1);
  const runId = last?.meta.r ?? '';
  const question = last?.response ?? '';
  useEffect(() => {
    if (!runId || useAgentRunStore.getState().pendingQuestion?.runId === runId) return;
    let here = true;
    void agentApi.getRun(runId).then((run) => {
      const waiting = here ? waitingQuestionOf(run, conversationPath, question) : null;
      if (waiting) useAgentRunStore.getState().setPendingQuestion(waiting);
    }).catch(() => undefined);
    return () => { here = false; };
  }, [conversationPath, runId, question]);
}
