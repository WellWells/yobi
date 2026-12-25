import { useCallback } from 'react';
import { attachmentApi } from '../api/electronApi';
import { useAppStore } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { findModelOption } from '../config/models';
import { useProviderModels } from './useProviderModels';
import { uploadRefusal } from './usePromptAttachments';
import { heldFor } from '../utils/sendOrigin';
import type { ExportToast } from './useCaptureExport';
import { readTurnAttachments } from '../../../shared/conversationDoc';
import { baseNameOf } from '../../../shared/conversationMove';
import { fillTemplate } from '../../../shared/fillTemplate';

export function useRewriteTask(
  askApart: (prompt: string, targetUrl: string, attachments: string[], from: string) => Promise<string | null>,
  setExportToast: (toast: ExportToast) => void,
) {
  const { extraModels } = useProviderModels();
  const t = useI18nStore((s) => s.t);

  const startRewrite = useCallback(async (nextUrl: string): Promise<void> => {
    const { selectedFile, fileContent, parsedBlocks, conversation } = useAppStore.getState();
    const prompt = parsedBlocks?.prompt?.trim() || fileContent?.trim();
    if (!selectedFile || !prompt) return;
    const paths = readTurnAttachments(conversation?.turns[0]?.meta).flatMap(({ path }) => (path ? [path] : []));
    const from = { path: selectedFile.path };
    try {
      const files = paths.length > 0 ? await heldFor(from, attachmentApi.left(paths)) : [];
      const refused = uploadRefusal(nextUrl, files.map(({ path, size }) => ({ name: baseNameOf(path), size })), t);
      if (refused) {
        setExportToast({ message: refused, level: 'warning' });
        return;
      }
      if (!await askApart(prompt, nextUrl, files.map(({ path }) => path), from.path)) return;
    } catch {
      setExportToast({ message: t('rewrite.enqueueFailed'), level: 'error' });
      return;
    }
    setExportToast({
      message: fillTemplate(t('rewrite.queued'), { model: findModelOption(nextUrl, extraModels).label }),
      level: 'info',
    });
  }, [askApart, t, setExportToast, extraModels]);

  return { startRewrite };
}
