import { ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';
import { IPC } from '../../shared/types';
import type { ChatCommandResult, FlowExecutionResult } from '../../shared/types';
import { cleanTitle } from '../../shared/conversationTitle';
import { CHAT_MODEL_VARIABLE, builtinById, canonicalBuiltin, isDesktopBuiltinFlowId, siteActionId } from '../../shared/builtinFlows';
import { parseXMediaInput } from '../../shared/xMedia';
import { postCardForTurn } from '../../shared/postCard';
import { MP3_LABEL } from '../../shared/ytdl';
import { config } from '../config';
import { listOutputFiles } from '../files';
import { deliverCommandResultToTempChat, saveCommandOutput } from '../chat/commandOutput';
import { beginChatRun } from '../chat/chatRuns';
import { keepFailedTurn } from '../chat/failedTurns';
import { keepQuestionAtQuit } from '../chat/unansweredAtQuit';
import { discardEmptyConversation } from '../output';
import { isTempChatMode } from '../tempChat';
import { asAskedNow } from '../tempChatScope';
import { sendLog, sendToRenderer } from '../helpers';
import { loadLanguageData, localizeUserFacingError, t } from '../i18n';
import { recordFlowManualStart } from '../flowMeter';
import type { IpcContext } from './context';
import type { StepProgress } from '../../shared/stepProgress';
import { whileConversationBusy } from '../conversationBusy';
import { IMAGE_TOOLS_FLOW_ID } from '../../shared/imageChat';
import { desktopImageAttachments, desktopImageReply } from '../chat/desktopImage';
import { IMAGE_CHAT_FLOW_ID } from '../../shared/imageRequest';
import { runImageCommand, type ImageRunOutcome } from '../chat/imageCommand';

const chatCommandStops = new Map<string, AbortController>();
const stoppedChatCommands = new Set<string>();

interface CommandEnding {
  own: () => boolean;
  quit: () => boolean;
}

function commandEnding(): CommandEnding {
  let began: 'own' | 'quit' | null = null;
  return {
    own: () => {
      if (began === 'quit') return false;
      began = 'own';
      return true;
    },
    quit: () => {
      if (began !== null) return false;
      began = 'quit';
      return true;
    },
  };
}

export function registerFlowChatCommandHandlers(ctx: IpcContext): void {
  const { flowManager } = ctx;

  const commandTurnFor = (flowId: string, command: string, input: string): { prompt: string; command: string } => {
    if (flowId === IMAGE_TOOLS_FLOW_ID) return { prompt: input.trim(), command: 'image' };
    if (flowId === IMAGE_CHAT_FLOW_ID) return { prompt: input.trim(), command: flowId };
    const builtin = isDesktopBuiltinFlowId(flowId);
    const resolved = builtin ? flowId : flowManager?.getChatCommandInfo(flowId, command)?.command || command || '';
    return { prompt: builtin ? input.trim() : `/${resolved}${input ? ` ${input}` : ''}`.trim(), command: resolved };
  };

  const keepCommandLine = (
    sent: { storedFlowId: string; command: string; input: string; conversationPath: string; attachments?: string[] },
    error: string,
    needsDownloadTools = false,
  ): Promise<string | null> => {
    const flowId = typeof sent.storedFlowId === 'string' ? canonicalBuiltin(sent.storedFlowId, sent.input) : sent.storedFlowId;
    const turn = commandTurnFor(flowId, sent.command, sent.input);
    return keepFailedTurn({
      conversationPath: sent.conversationPath,
      prompt: turn.prompt,
      error,
      ...(turn.command ? { command: turn.command } : {}),
      ...(sent.attachments ? { attachments: sent.attachments } : {}),
      ...(needsDownloadTools ? { needsDownloadTools } : {}),
    });
  };

  const settleChatCommand = async (
    outcome: ChatCommandResult,
    sent: {
      storedFlowId: string; command: string; input: string; conversationPath?: string | undefined;
      stopped: boolean; owner: string; ending: CommandEnding; attachments?: string[];
    },
  ): Promise<ChatCommandResult> => {
    const { conversationPath } = sent;
    if (outcome.filePath || outcome.result.toAgent || !conversationPath || isTempChatMode()) return outcome;
    if (!sent.ending.own()) return outcome;
    const { result } = outcome;
    let kept: string | null = null;
    if (!result.success && !sent.stopped) {
      const error = result.displayError ?? localizeUserFacingError(result.error ?? '', (await loadLanguageData(config.locale)) ?? {});
      kept = await keepCommandLine({ ...sent, conversationPath }, error, result.needsDownloadTools);
    }
    if (!kept && !await discardEmptyConversation(conversationPath, sent.owner)) return outcome;
    sendToRenderer(IPC.FILE_LIST, await listOutputFiles());
    return kept ? { ...outcome, filePath: kept } : outcome;
  };

  const runFlowChatCommand = async (
    storedFlowId: string,
    command: string,
    input: string,
    conversationPath?: string,
    progressId?: string,
    modelUrl?: string,
    owner?: string,
    ending?: CommandEnding,
    attachments?: string[],
  ): Promise<ChatCommandResult> => {
    const startedAt = Date.now();
    const flowId = typeof storedFlowId === 'string' ? canonicalBuiltin(storedFlowId, input ?? '') : storedFlowId;
    const failed = (error: string): ChatCommandResult => ({
      result: { flowId, success: false, outputs: {}, error, completedSteps: 0, totalSteps: 0, completedAt: new Date().toISOString() },
    });
    if (flowId === IMAGE_TOOLS_FLOW_ID) {
      const stop = new AbortController();
      if (owner) chatCommandStops.set(owner, stop);
      const temporary = isTempChatMode();
      try {
        const reply = await desktopImageReply(
          input, attachments ?? [], config.builtinCommands?.imageToolsEnabled !== false, temporary, stop.signal,
        );
        if (stop.signal.aborted || (ending && !ending.own())) return failed('');
        const result = {
          flowId, success: true, outputs: {}, finalOutput: reply.response, savedFiles: reply.files ?? [],
          completedSteps: 1, totalSteps: 1, completedAt: new Date().toISOString(),
        };
        if (temporary) {
          deliverCommandResultToTempChat(reply);
          return { result };
        }
        const filePath = await saveCommandOutput({ ...reply, conversationPath });
        sendToRenderer(IPC.FILE_LIST, await listOutputFiles());
        return { result, filePath };
      } catch (error) {
        if (stop.signal.aborted) return failed('');
        return failed(localizeUserFacingError(error instanceof Error ? error.message : String(error), (await loadLanguageData(config.locale)) ?? {}));
      } finally {
        if (owner) chatCommandStops.delete(owner);
      }
    }
    if (flowId === IMAGE_CHAT_FLOW_ID) {
      const stop = typeof progressId === 'string' && progressId ? new AbortController() : null;
      if (stop) chatCommandStops.set(progressId as string, stop);
      let outcome: ImageRunOutcome;
      try {
        const drawing = runImageCommand(flowManager ?? undefined, {
          prompt: (input ?? '').trim(),
          strings: (await loadLanguageData(config.locale)) ?? {},
          origin: 'app',
          ...(conversationPath ? { conversationPath } : {}),
          ...(stop ? { signal: stop.signal } : {}),
          ...(owner ? { sendId: owner } : {}),
          ...(ending ? { claimWrite: ending.own } : {}),
        });
        const stoppedNow = stop
          ? new Promise<ImageRunOutcome>((resolve) => stop.signal.addEventListener('abort', () => resolve({ success: false, error: '', providerLabel: '' }), { once: true }))
          : null;
        outcome = await (stoppedNow ? Promise.race([drawing, stoppedNow]) : drawing);
      } finally {
        if (stop) chatCommandStops.delete(progressId as string);
      }
      if (!outcome.success) {
        const error = outcome.error ?? '';
        return { result: { ...failed(error).result, displayError: error } };
      }
      return {
        result: {
          flowId, success: true, outputs: {}, finalOutput: outcome.answer ?? '', completedSteps: 1, totalSteps: 1,
          completedAt: new Date().toISOString(), lastLlmProvider: outcome.providerLabel,
        },
        ...(outcome.filePath ? { filePath: outcome.filePath } : {}),
      };
    }
    if (!flowManager) return failed('FlowManager not available');

    const info = flowManager.getChatCommandInfo(flowId, command);
    const inputVariable = info?.inputVariable ?? 'input';
    const inputPreview = (input ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    sendLog(`💬 [Flow] Chat command /${info?.command || command} → {{${inputVariable}}}="${inputPreview}"`);
    const onProgress = typeof progressId === 'string' && progressId
      ? (progress: StepProgress) => sendToRenderer(IPC.FLOW_CHAT_COMMAND_PROGRESS, { progressId, progress })
      : undefined;
    const vars: Record<string, string> = { [inputVariable]: input ?? '' };
    const chatModel = typeof modelUrl === 'string' ? modelUrl.trim() : '';
    if (isDesktopBuiltinFlowId(flowId) && chatModel) vars[CHAT_MODEL_VARIABLE] = chatModel;
    const stop = typeof progressId === 'string' && progressId ? new AbortController() : null;
    if (stop) chatCommandStops.set(progressId as string, stop);
    if (!(input ?? '').trim()) recordFlowManualStart(flowId);
    let flowResult: FlowExecutionResult;
    try {
      const { result } = flowManager.queueExecutionWithId(flowId, vars, 'chat', onProgress, stop?.signal);
      flowResult = await result;
    } finally {
      if (stop) chatCommandStops.delete(progressId as string);
    }
    if (flowResult.toAgent) return { result: flowResult };

    const finalOutput = (flowResult.finalOutput ?? '').trim();
    if (!flowResult.success || !finalOutput) {
      sendLog(flowResult.success
        ? `⚠️ [Flow] Chat command /${info?.command || command} produced no final output — nothing to show in chat`
        : `❌ [Flow] Chat command /${info?.command || command} failed: ${flowResult.error ?? 'unknown error'}`);
      return { result: flowResult };
    }

    try {
      const langData = await loadLanguageData(config.locale);
      const flow = flowManager.flowById(flowId);
      const { prompt: turnPrompt, command: resolvedCommand } = commandTurnFor(flowId, command, input ?? '');
      const shown = builtinById(flowId);
      const xPost = shown?.action === 'post' ? parseXMediaInput(input ?? '')?.url : undefined;
      const saveId = shown?.action === 'post' ? siteActionId(shown.site, 'save') : null;
      const audioId = shown?.action === 'post' ? siteActionId(shown.site, 'audioChat') : null;
      const markdownOptions = {
        prompt: turnPrompt,
        response: finalOutput,
        title: cleanTitle(flowResult.titleHint ?? '')
          || cleanTitle(flow?.name ?? '')
          || (langData?.['flow.trigger.chat'] ?? 'Chat Skill'),
        provider: flowResult.lastLlmProvider || (langData?.['chat.command.providerLabel'] ?? 'Flow'),
        providerLabel: langData?.['md.provider'] ?? 'Provider',
        promptLabel: langData?.['md.prompt'] ?? 'Prompt',
        responseLabel: langData?.['md.response'] ?? 'Response',
        timestampLabel: langData?.['md.timestamp'] ?? 'Time',
      };

      const chatMedia = flowResult.chatMedia ?? [];
      const buttons = resolvedCommand
        ? (flowResult.buttons ?? []).map((b) => ({ l: b.label, i: `/${resolvedCommand} ${b.input}`, ...(b.image ? { p: b.image } : {}) }))
        : [];
      if (xPost && saveId && chatMedia.length > 0 && buttons.length === 0) {
        buttons.push({ l: t(langData ?? {}, 'x.download.button'), i: `/${saveId} ${xPost}` });
        if (audioId && flowResult.offersMp3) buttons.push({ l: MP3_LABEL, i: `/${audioId} ${xPost}` });
      }
      const files = flowResult.savedFiles ?? [];
      const postCard = postCardForTurn(flowResult.postCard, markdownOptions.response);
      if (isTempChatMode()) {
        deliverCommandResultToTempChat({
          markdownOptions,
          prompt: markdownOptions.prompt,
          response: markdownOptions.response,
          ...(flowResult.displayText ? { displayText: flowResult.displayText } : {}),
          providerLabel: markdownOptions.provider,
          ...(resolvedCommand ? { command: resolvedCommand } : {}),
          ...(flowResult.tokenUsage ? { usage: flowResult.tokenUsage } : {}),
          ...(buttons.length > 0 ? { buttons } : {}),
          ...(files.length > 0 ? { files } : {}),
          ...(chatMedia.length > 0 ? { chatMedia } : {}),
          ...(xPost ? { xPost } : {}),
          ...(postCard ? { postCard } : {}),
          ...(flowResult.needsDownloadTools ? { needsDownloadTools: true } : {}),
          startedAt,
        });
        return { result: flowResult };
      }

      if (ending && !ending.own()) return { result: flowResult };
      const filePath = await saveCommandOutput({
        conversationPath,
        markdownOptions,
        prompt: markdownOptions.prompt,
        asked: (input ?? '').trim(),
        response: markdownOptions.response,
        ...(flowResult.displayText ? { displayText: flowResult.displayText } : {}),
        providerLabel: markdownOptions.provider,
        ...(resolvedCommand ? { command: resolvedCommand } : {}),
        usage: flowResult.tokenUsage,
        ...(buttons.length > 0 ? { buttons } : {}),
        ...(files.length > 0 ? { files } : {}),
        ...(chatMedia.length > 0 ? { chatMedia } : {}),
        ...(xPost ? { xPost } : {}),
        ...(postCard ? { postCard } : {}),
        ...(flowResult.needsDownloadTools ? { needsDownloadTools: true } : {}),
        startedAt,
      });
      sendToRenderer(IPC.FILE_LIST, await listOutputFiles());
      return { result: flowResult, filePath };
    } catch (err: unknown) {
      sendLog(`⚠️ [Flow] Failed to save chat-skill result: ${err instanceof Error ? err.message : String(err)}`);
      return { result: flowResult };
    }
  };

  ipcMain.handle(IPC.FLOW_RUN_CHAT_COMMAND, (
    _event,
    storedFlowId: string,
    command: string,
    input: string,
    conversationPath?: string,
    progressId?: string,
    modelUrl?: string,
    rawAttachments?: unknown,
  ): Promise<ChatCommandResult> => asAskedNow(() => {
    const attachments = storedFlowId === IMAGE_TOOLS_FLOW_ID ? desktopImageAttachments(rawAttachments) : [];
    const owner = typeof progressId === 'string' && progressId ? progressId : randomUUID();
    const ending = commandEnding();
    const endRun = beginChatRun({
      id: owner,
      kind: 'command',
      conversationPath: conversationPath ?? '',
      prompt: commandTurnFor(canonicalBuiltin(storedFlowId, input ?? ''), command, input ?? '').prompt,
      ...(attachments.length ? { attachments } : {}),
    });
    let settling: Promise<unknown> | null = null;
    const releaseQuit = keepQuestionAtQuit((reason) => {
      if (!conversationPath || isTempChatMode()) return null;
      if (stoppedChatCommands.has(owner) || !ending.quit()) return settling;
      chatCommandStops.get(owner)?.abort();
      return keepCommandLine({ storedFlowId, command, input: input ?? '', conversationPath, attachments }, reason);
    });
    const running = whileConversationBusy(
      conversationPath,
      'flowCommand',
      async () => {
        try {
          const outcome = await runFlowChatCommand(storedFlowId, command, input, conversationPath, progressId, modelUrl, owner, ending, attachments);
          const stopped = typeof progressId === 'string' && stoppedChatCommands.delete(progressId);
          return await settleChatCommand(outcome, { storedFlowId, command, input: input ?? '', conversationPath, stopped, owner, ending, attachments });
        } finally {
          releaseQuit();
          endRun();
        }
      },
      owner,
    );
    settling = running;
    return running;
  }, conversationPath));

  ipcMain.handle(IPC.FLOW_STOP_CHAT_COMMAND, (_event, progressId: unknown) => {
    if (typeof progressId !== 'string') return false;
    const stop = chatCommandStops.get(progressId);
    if (!stop || stop.signal.aborted) return false;
    stoppedChatCommands.add(progressId);
    stop.abort();
    sendLog('⏹️ [Flow] Chat command stopped from the composer');
    return true;
  });
}
