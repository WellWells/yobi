import { fileApi } from '../api/electronApi';
import { showAppNotice } from '../hooks/useUiNotifications';
import type { MarkdownExportResult } from '../../../shared/types';

export async function exportConversationMarkdown(filePath: string, t: (key: string) => string): Promise<void> {
  const result: MarkdownExportResult = await fileApi.exportMarkdown(filePath).catch(() => ({ ok: false }));
  if (result.ok) {
    showAppNotice({ message: t('header.menu.export.markdownSaved'), level: 'success', filePath: result.filePath });
    return;
  }
  if (result.canceled) return;
  showAppNotice({ message: t('header.menu.export.markdownFailed'), level: 'error' });
}
