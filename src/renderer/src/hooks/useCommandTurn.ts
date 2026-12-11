import { startTransition, useCallback, useRef } from 'react';
import { attachmentMetaNames } from '../../../shared/conversationDoc';
import { fileApi } from '../api/electronApi';
import { NEW_CONVERSATION_KEY, useAppStore } from '../store/appStore';
import { remapPathValues, useConversationMoves } from '../store/conversationMoves';
import { consumeSendStopped, giveBackStoppedPrompt } from '../utils/stoppedSends';

export function pendingPromptOf(sendId: string): string {
  for (const turns of Object.values(useAppStore.getState().pendingTurns)) {
    const turn = turns.find((candidate) => candidate.sendId === sendId);
    if (turn) return turn.prompt;
  }
  return '';
}

let commandSendCounter = 0;
function nextCommandSendId(): string {
  commandSendCounter += 1;
  return `cmd-${Date.now()}-${commandSendCounter}`;
}

export interface CommandTurnStart {
  conversationPath: string;
  prompt: string;
  runId?: string;
  attachments?: string[];
  command?: boolean;
}

async function showLanded(sendId: string, origin: string | undefined, filePath: string): Promise<void> {
  const latest = await fileApi.getList();
  const stillHere = (useAppStore.getState().selectedFile?.path ?? '') === (origin ?? '');
  useAppStore.getState().setFiles(latest);

  const file = latest.find((candidate) => candidate.path === filePath);
  if (!stillHere || !file) {
    if (file) useAppStore.getState().markFileUnread(file.path);
    useAppStore.getState().clearPendingTurn(sendId);
    return;
  }

  useAppStore.getState().selectFile(file);
  const content = await fileApi.getContent(file.path);
  startTransition(() => {
    useAppStore.getState().setFileContent(content);
    useAppStore.getState().clearPendingTurn(sendId);
  });
}

export function useCommandTurn() {
  const originBySendId = useRef(new Map<string, string>());
  useConversationMoves((moves) => remapPathValues(originBySendId.current, moves));

  const begin = useCallback(({ conversationPath, prompt, runId, attachments, command }: CommandTurnStart): string => {
    const sendId = nextCommandSendId();
    const attached = attachmentMetaNames(attachments ?? []);
    originBySendId.current.set(sendId, conversationPath);
    useAppStore.getState().addPendingTurn(
      conversationPath || NEW_CONVERSATION_KEY,
      {
        sendId,
        prompt,
        beganAt: Date.now(),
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
      void showLanded(sendId, origin, keptPath).catch(() => useAppStore.getState().clearPendingTurn(sendId));
      return stoppedByUser;
    }
    if (stoppedByUser) giveBackStoppedPrompt(pendingPromptOf(sendId));
    useAppStore.getState().clearPendingTurn(sendId);
    return stoppedByUser;
  }, []);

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
    const origin = originBySendId.current.get(sendId) ?? '';
    originBySendId.current.delete(sendId);
    next(origin);
    useAppStore.getState().clearPendingTurn(sendId);
  }, []);

  return { begin, finish, fail, handOver };
}
