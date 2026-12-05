import { startTransition, useCallback, useEffect, useRef } from 'react';
import type { ChatTurnEvent, ShellOutputEvent, ShellRunReply } from '../../../shared/types';
import { attachmentMetaNames } from '../../../shared/conversationDoc';
import { fileApi, promptApi, ipcEvents, shellApi } from '../api/electronApi';
import { NEW_CONVERSATION_KEY, useAppStore } from '../store/appStore';
import { remapPathValues, useConversationMoves } from '../store/conversationMoves';
import { conversationForSend } from './conversationForSend';
import { pendingPromptOf } from './useCommandTurn';
import { consumeSendStopped, giveBackStoppedPrompt } from '../utils/stoppedSends';

export interface SendTurnRequest {
  prompt: string;
  targetUrl: string;
  attachments?: string[];
}

let sendCounter = 0;
function nextSendId(): string {
  sendCounter += 1;
  return `send-${Date.now()}-${sendCounter}`;
}

export function useConversationTurns(onError: (message: string) => void) {
  const originBySendId = useRef(new Map<string, string>());
  useConversationMoves((moves) => remapPathValues(originBySendId.current, moves));

  const sendTurn = useCallback(({ prompt, targetUrl, attachments }: SendTurnRequest): void => {
    void (async () => {
      const conversationPath = await conversationForSend(prompt);
      const sendId = nextSendId();
      const attached = attachmentMetaNames(attachments ?? []);
      originBySendId.current.set(sendId, conversationPath);
      useAppStore.getState().addPendingTurn(
        conversationPath || NEW_CONVERSATION_KEY,
        { sendId, prompt, ...(attached.length > 0 ? { attachments: attached, attachmentFiles: attachments } : {}) },
      );

      promptApi.triggerWithOptions({
        prompt,
        targetUrl,
        sendId,
        ...(conversationPath ? { conversationPath } : {}),
        ...(attachments && attachments.length > 0 ? { attachments } : {}),
      });
    })();
  }, []);

  const runShell = useCallback(({ command, targetUrl }: { command: string; targetUrl: string }): void => {
    void (async () => {
      const record = `! ${command}`;
      const conversationPath = await conversationForSend(record);
      const sendId = nextSendId();
      originBySendId.current.set(sendId, conversationPath);
      useAppStore.getState().addPendingTurn(
        conversationPath || NEW_CONVERSATION_KEY,
        { sendId, prompt: record, shell: { command, output: '', running: true } },
      );
      const reply = await shellApi.run({
        command,
        targetUrl,
        sendId,
        ...(conversationPath ? { conversationPath } : {}),
      }).catch((): ShellRunReply => ({ ok: false, error: '' }));
      if (reply.ok) return;
      originBySendId.current.delete(sendId);
      useAppStore.getState().clearPendingTurn(sendId);
      if (reply.error) onError(reply.error);
    })();
  }, [onError]);

  useEffect(() => {
    const unsubscribe = ipcEvents.onChatTurn((event: ChatTurnEvent) => {
      void handleChatTurn(event, originBySendId.current, onError);
    });
    return unsubscribe;
  }, [onError]);

  useEffect(() => shellApi.onOutput((event: ShellOutputEvent) => {
    useAppStore.getState().updatePendingShell(event.sendId, {
      shellLabel: event.shell,
      folder: event.folder,
      running: !event.done,
      output: event.text,
      ...(event.done ? { exitCode: event.exitCode, stopped: event.stopped } : {}),
    });
  }), []);

  return { sendTurn, runShell };
}

async function handleChatTurn(
  event: ChatTurnEvent,
  origins: Map<string, string>,
  onError: (message: string) => void,
): Promise<void> {
  const store = useAppStore.getState();
  const origin = origins.get(event.sendId);
  origins.delete(event.sendId);

  if (event.stopped) {
    consumeSendStopped(event.sendId);
    if (!event.kept) giveBackStoppedPrompt(pendingPromptOf(event.sendId));
  } else if (event.phase === 'error') {
    onError(event.error ?? '');
  }
  if (event.phase === 'error') {
    if (!event.kept) {
      store.clearPendingTurn(event.sendId);
      return;
    }
  }
  if (!event.conversationPath) {
    store.clearPendingTurn(event.sendId);
    return;
  }

  const latest = await fileApi.getList();
  const stillHere = (useAppStore.getState().selectedFile?.path ?? '') === (origin ?? '');
  store.setFiles(latest);

  const file = latest.find((candidate) => candidate.path === event.conversationPath);
  if (!stillHere || !file) {
    if (file) store.markFileUnread(file.path);
    store.clearPendingTurn(event.sendId);
    return;
  }

  useAppStore.getState().selectFile(file);
  const content = await fileApi.getContent(file.path);
  startTransition(() => {
    useAppStore.getState().setFileContent(content);
    useAppStore.getState().clearPendingTurn(event.sendId);
  });
}
