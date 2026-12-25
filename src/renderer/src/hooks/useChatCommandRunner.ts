import { useCallback } from 'react';
import { useAppStore } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { flowApi } from '../api/electronApi';
import { IMAGE_TOOLS_FLOW_ID } from '../../../shared/imageChat';
import { isUntypedBuiltinCommand } from '../../../shared/imageRequest';
import { conversationForSend } from './conversationForSend';
import { useCommandTurn } from './useCommandTurn';
import type { ChatCommand } from './useChatCommands';
import type { ExportToast } from './useCaptureExport';
import { sameTempChat, sendOrigin, type SendOrigin } from '../utils/sendOrigin';
import { fillTemplate } from '../../../shared/fillTemplate';

export function useChatCommandRunner(
  setToast: (toast: ExportToast) => void,
  askAgent: (request: string, conversationPath: string) => void,
) {
  const t = useI18nStore((s) => s.t);
  const { begin, finish, fail, refuse, handOver } = useCommandTurn();

  const failToast = useCallback((command: string, error: string): void => {
    setToast({
      message: isUntypedBuiltinCommand(command)
        ? error
        : fillTemplate(t('chat.command.error'), { command, error }),
      level: 'error',
    });
  }, [setToast, t]);

  const doneToast = useCallback((command: string): void => {
    setToast({ message: fillTemplate(t('chat.command.done'), { command }), level: 'success' });
  }, [setToast, t]);

  const runCommand = useCallback(async (cmd: ChatCommand, input: string, attachments?: string[], from: SendOrigin = sendOrigin()): Promise<void> => {
    const untyped = isUntypedBuiltinCommand(cmd.flowId);
    const modelUrl = untyped ? useAppStore.getState().aiUrl : undefined;
    const typed = untyped || cmd.flowId === IMAGE_TOOLS_FLOW_ID ? input : `/${cmd.command}${input ? ` ${input}` : ''}`;
    const conversationPath = await conversationForSend(typed, from);

    const sendId = begin({ conversationPath, prompt: input, typed, command: true, ...(attachments ? { attachments } : {}) });
    const stopProgress = flowApi.onChatCommandProgress(({ progressId, progress }) => {
      if (progressId === sendId) useAppStore.getState().setPendingTurnProgress(sendId, progress);
    });
    try {
      const { result, filePath } = await flowApi.runChatCommand(cmd.flowId, cmd.command, input, conversationPath || undefined, sendId, modelUrl, attachments);
      if (!result.success) {
        if (!fail(sendId, filePath)) failToast(cmd.command, result.displayError ?? result.error ?? '');
        return;
      }
      const { toAgent } = result;
      if (toAgent) {
        if (!sameTempChat(from)) refuse(sendId);
        else handOver(sendId, (path) => askAgent(toAgent, path));
        return;
      }
      await finish(sendId, filePath);
      if (!filePath && !untyped && cmd.flowId !== IMAGE_TOOLS_FLOW_ID) doneToast(cmd.command);
    } catch (err: unknown) {
      if (!refuse(sendId)) failToast(cmd.command, err instanceof Error ? err.message : String(err));
    } finally {
      stopProgress();
    }
  }, [begin, finish, fail, refuse, handOver, askAgent, failToast, doneToast, setToast, t]);

  return { runCommand };
}
