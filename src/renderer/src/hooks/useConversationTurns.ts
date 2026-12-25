import { useCallback, useEffect, useRef } from 'react';
import type { ChatTurnEvent, ShellOutputEvent, ShellRunReply } from '../../../shared/types';
import { attachmentMetaNames } from '../../../shared/conversationDoc';
import { promptApi, ipcEvents, shellApi } from '../api/electronApi';
import { NEW_CONVERSATION_KEY, useAppStore } from '../store/appStore';
import { remapPathValues, useConversationMoves } from '../store/conversationMoves';
import { conversationForSend } from './conversationForSend';
import { showLanded } from './openConversationFile';
import { newSendId } from '../utils/sendId';
import type { SendOrigin } from '../utils/sendOrigin';
import { consumeSendStopped } from '../utils/stoppedSends';

export interface SendTurnRequest {
  prompt: string;
  targetUrl: string;
  attachments?: string[];
  from?: SendOrigin;
}

export function useConversationTurns(onError: (message: string) => void) {
  const originBySendId = useRef(new Map<string, string>());
  useConversationMoves((moves) => remapPathValues(originBySendId.current, moves));

  const sendTurn = useCallback(({ prompt, targetUrl, attachments, from }: SendTurnRequest): void => {
    void (async () => {
      const conversationPath = await conversationForSend(prompt, from);
      const sendId = newSendId('send');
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
      }).catch(() => {
        if (originBySendId.current.delete(sendId)) useAppStore.getState().giveBackSend(sendId);
      });
    })();
  }, []);

  const askApart = useCallback(async (prompt: string, targetUrl: string, attachments: string[], from: string): Promise<string | null> => {
    const sendId = newSendId('send');
    originBySendId.current.set(sendId, from);
    try {
      return await promptApi.triggerWithOptions({ prompt, targetUrl, sendId, ...(attachments.length > 0 ? { attachments, attachmentsIfThere: true } : {}) });
    } catch (err: unknown) {
      originBySendId.current.delete(sendId);
      throw err;
    }
  }, []);

  const runShell = useCallback(({ command, targetUrl }: { command: string; targetUrl: string }): void => {
    void (async () => {
      const record = `! ${command}`;
      const conversationPath = await conversationForSend(record);
      const sendId = newSendId('send');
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
      useAppStore.getState().giveBackSend(sendId);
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

  return { sendTurn, askApart, runShell };
}

async function handleChatTurn(
  event: ChatTurnEvent,
  origins: Map<string, string>,
  onError: (message: string) => void,
): Promise<void> {
  if (!origins.has(event.sendId)) return;
  const store = useAppStore.getState();
  const origin = origins.get(event.sendId);
  origins.delete(event.sendId);

  if (event.stopped) {
    consumeSendStopped(event.sendId);
    if (!event.kept) store.giveBackSend(event.sendId);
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

  await showLanded(event.sendId, origin, event.conversationPath);
}
