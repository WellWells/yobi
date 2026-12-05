import { fileApi } from '../../api/electronApi';
import { copyToClipboard } from '../../hooks/useCopyFeedback';
import { showAppNotice } from '../../hooks/useUiNotifications';
import { conversationPlainMarkdown } from './conversationText';
import { fillTemplate } from '../../../../shared/fillTemplate';

type Translate = (key: string) => string;

function confirmCopied(ok: boolean, message: string): void {
  if (!ok) return;
  showAppNotice({ message, level: 'success' });
}

export async function copyPathWithNotice(filePath: string, t: Translate): Promise<void> {
  confirmCopied(await copyToClipboard(filePath), t('header.menu.copied.path'));
}

export async function copyFullTextWithNotice(filePath: string, t: Translate): Promise<void> {
  const raw = await fileApi.getContent(filePath);
  if (raw === null) return;
  confirmCopied(await copyToClipboard(conversationPlainMarkdown(raw, { unsupported: t('notion.block.unsupported') })), t('header.menu.copied.full'));
}

export async function copyFilesWithNotice(filePaths: string[], t: Translate): Promise<void> {
  if (filePaths.length === 0) return;
  const copied = await fileApi.copyFiles(filePaths);
  if (copied === 0) return;
  const message = copied === 1
    ? t('context.copied.file')
    : fillTemplate(t('selection.copied.files'), { count: String(copied) });
  showAppNotice({ message, level: 'success' });
}
