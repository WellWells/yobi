import { existsSync } from 'node:fs';
import { ipcMain } from 'electron';
import { IPC } from '../../shared/types';
import type { PromptTriggerOptions } from '../../shared/types';
import { beginChatRun, chatRuns } from '../chat/chatRuns';
import { config } from '../config';
import { getProviderLabel } from '../providers';
import { sendLog, normalizeAiUrl, createTaskId } from '../helpers';
import { loadLanguageData, localizeUserFacingError } from '../i18n';
import { reportSendFailure } from '../taskReporting';
import { keepQuestionAtQuit } from '../chat/unansweredAtQuit';
import { titleFromPrompt } from '../output';
import { whileConversationBusy } from '../conversationBusy';
import { pinsProvider, resolveUrlPrompt } from '../urlParser';
import { providerAttachmentCapacity } from '../botChat/attachmentPlan';
import type { IpcContext } from './context';
import { landPlaceAnswer, readPlaceAnswer } from './placeSend';
import { isTempChatMode } from '../tempChat';
import { asAskedNow } from '../tempChatScope';

export function registerChatSendHandlers(ctx: IpcContext): void {
  const { queue } = ctx;
  const preparing = new Map<string, AbortController>();

  async function enqueuePromptFromUi(
    rawPrompt: string,
    targetUrl?: string,
    attachments?: string[],
    conversation?: { conversationPath?: string; sendId?: string },
  ): Promise<string | null> {
    const text = (rawPrompt ?? '').trim();
    if (!text) {
      sendLog('⚠️ Empty UI prompt ignored');
      return null;
    }
    return whileConversationBusy(
      conversation?.conversationPath,
      'sending',
      () => queuePromptFromUi(text, targetUrl, attachments, conversation),
      conversation?.sendId,
    );
  }

  async function queuePromptFromUi(
    text: string,
    targetUrl?: string,
    attachments?: string[],
    conversation?: { conversationPath?: string; sendId?: string },
  ): Promise<string | null> {
    const temporaryChat = isTempChatMode();
    const resolvedTargetUrl = targetUrl?.trim()
      ? normalizeAiUrl(targetUrl)
      : config.targetUrl;
    const unanswered = {
      sendId: conversation?.sendId ?? '',
      conversationPath: conversation?.conversationPath ?? '',
      prompt: text,
      ...(attachments?.length ? { attachments } : {}),
      ...(temporaryChat ? { temporary: true } : {}),
    };
    const stop = new AbortController();
    if (unanswered.sendId) preparing.set(unanswered.sendId, stop);
    let keptAtQuit = false;
    const releaseQuit = keepQuestionAtQuit((reason) => {
      if (!unanswered.sendId || !unanswered.conversationPath) return null;
      keptAtQuit = true;
      return queue.stoppedBeforeQueue(unanswered.sendId)
        ? reportSendFailure(unanswered, '', true)
        : reportSendFailure(unanswered, reason);
    });
    const prepared = (): void => {
      releaseQuit();
      preparing.delete(unanswered.sendId);
    };

    let resolved: Awaited<ReturnType<typeof resolveUrlPrompt>>;
    let langData: Record<string, string> = {};
    try {
      langData = (await loadLanguageData(config.locale) ?? {}) as Record<string, string>;
      stop.signal.throwIfAborted();
      const place = attachments?.length ? null : await readPlaceAnswer(text, langData, stop.signal);
      if (place) {
        prepared();
        if (keptAtQuit) return null;
        if (queue.stoppedBeforeQueue(unanswered.sendId)) await reportSendFailure(unanswered, '', true);
        else await landPlaceAnswer(unanswered, place, langData);
        return null;
      }
      resolved = await resolveUrlPrompt(text, {
        langData,
        youtubePrompt: config.youtubePrompt,
        targetUrl: resolvedTargetUrl,
        onLog: sendLog,
        hotelReviews: true,
        signal: stop.signal,
        ...(providerAttachmentCapacity(resolvedTargetUrl) > (attachments?.length ?? 0) ? { pictures: true } : {}),
      });
    } catch (err) {
      prepared();
      if (keptAtQuit) return null;
      if (queue.stoppedBeforeQueue(unanswered.sendId)) {
        await reportSendFailure(unanswered, '', true);
        return null;
      }
      const raw = err instanceof Error ? err.message : String(err);
      sendLog(`⚠️ UI prompt not queued: ${raw}`);
      await reportSendFailure(unanswered, localizeUserFacingError(raw, langData));
      return null;
    }
    prepared();
    if (keptAtQuit) return null;
    const finalTargetUrl = resolved.forceProviderUrl ?? resolvedTargetUrl;

    const id = createTaskId();
    queue.enqueue({
      id,
      prompt: resolved.prompt,
      displayPrompt: resolved.displayPrompt,
      targetUrl: finalTargetUrl,
      title: resolved.title,
      source: 'ui',
      ...(resolved.picture
        ? { attachments: [...(attachments ?? []), resolved.picture], ephemeralAttachments: true }
        : { attachments }),
      conversationPath: conversation?.conversationPath,
      temporaryChat,
      placeholderTitle: titleFromPrompt(text),
      sendId: conversation?.sendId,
      ...(resolved.prompt !== text ? { external: true } : {}),
      ...(resolved.map ? { mapPlace: resolved.map } : {}),
      ...(resolved.placePhotos?.length ? { placePhotos: resolved.placePhotos } : {}),
      ...(pinsProvider(resolved) ? { providerPinned: true as const } : {}),
    });
    sendLog(`[${id}] 🎯 UI prompt queued for ${getProviderLabel(finalTargetUrl)}`);
    return id;
  }

  ipcMain.handle(IPC.CHAT_RUNS_GET, () => chatRuns());
  ipcMain.handle(IPC.TRIGGER_PROMPT_WITH_OPTIONS, (_event, options: PromptTriggerOptions) => {
    const attachments = options?.attachmentsIfThere ? options.attachments?.filter((file) => existsSync(file)) : options?.attachments;
    if (options?.prompt?.trim()) {
      beginChatRun({
        id: options.sendId ?? '',
        kind: 'chat',
        conversationPath: options.conversationPath ?? '',
        prompt: options.prompt,
        ...(attachments?.length ? { attachments } : {}),
      });
    }
    return asAskedNow(() => enqueuePromptFromUi(options?.prompt ?? '', options?.targetUrl, attachments, {
      conversationPath: options?.conversationPath,
      sendId: options?.sendId,
    }), options?.conversationPath);
  });

  ipcMain.handle(IPC.CHAT_STOP_SEND, (_event, sendId: unknown) => {
    if (typeof sendId !== 'string') return false;
    const id = sendId.trim();
    const read = preparing.get(id);
    const stopped = queue.stopSend(id) || read !== undefined;
    read?.abort();
    if (stopped) sendLog(`🛑 Stop pressed for chat send ${sendId}`);
    return stopped;
  });
}
