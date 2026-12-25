import { useCallback, useRef } from 'react';
import { attachmentMetaNames } from '../../../shared/conversationDoc';
import { NEW_CONVERSATION_KEY, useAppStore } from '../store/appStore';
import { remapPathValues, useConversationMoves } from '../store/conversationMoves';
import { newSendId } from '../utils/sendId';
import { showLanded } from './openConversationFile';
import { consumeSendStopped } from '../utils/stoppedSends';

export interface CommandTurnStart {
  conversationPath: string;
  prompt: string;
  typed?: string;
  runId?: string;
  attachments?: string[];
  command?: boolean;
}

export function useCommandTurn() {
  const originBySendId = useRef(new Map<string, string>());
  useConversationMoves((moves) => remapPathValues(originBySendId.current, moves));

  const begin = useCallback(({ conversationPath, prompt, typed, runId, attachments, command }: CommandTurnStart): string => {
    const sendId = newSendId('cmd');
    const attached = attachmentMetaNames(attachments ?? []);
    originBySendId.current.set(sendId, conversationPath);
    useAppStore.getState().addPendingTurn(
      conversationPath || NEW_CONVERSATION_KEY,
      {
        sendId,
        prompt,
        beganAt: Date.now(),
        ...(typed && typed !== prompt ? { typed } : {}),
        ...(runId ? { runId } : {}),
        ...(attached.length > 0 ? { attachments: attached, attachmentFiles: attachments } : {}),
        ...(command ? { command } : {}),
      },
    );
    return sendId;
  }, []);

  const fail = useCallback((sendId: string, keptPath?: string): boolean => {
    const origin = originBySendId.current.get(sendId);
    originBySendId.current.delete(sendId);
    const stoppedByUser = consumeSendStopped(sendId);
    if (keptPath) {
      void showLanded(sendId, origin, keptPath);
      return stoppedByUser;
    }
    if (stoppedByUser) useAppStore.getState().giveBackSend(sendId);
    else useAppStore.getState().clearPendingTurn(sendId);
    return stoppedByUser;
  }, []);

  const refuse = useCallback((sendId: string): boolean => {
    originBySendId.current.delete(sendId);
    useAppStore.getState().giveBackSend(sendId);
    return consumeSendStopped(sendId);
  }, []);

  const originOf = useCallback((sendId: string): string => originBySendId.current.get(sendId) ?? '', []);

  const finish = useCallback(async (sendId: string, filePath?: string): Promise<void> => {
    const origin = originBySendId.current.get(sendId);
    originBySendId.current.delete(sendId);

    if (!filePath) {
      useAppStore.getState().clearPendingTurn(sendId);
      return;
    }
    await showLanded(sendId, origin, filePath);
  }, []);

  const handOver = useCallback((sendId: string, next: (conversationPath: string) => void): void => {
    const origin = originOf(sendId);
    originBySendId.current.delete(sendId);
    next(origin);
    useAppStore.getState().clearPendingTurn(sendId);
  }, [originOf]);

  return { begin, finish, fail, refuse, originOf, handOver };
}
