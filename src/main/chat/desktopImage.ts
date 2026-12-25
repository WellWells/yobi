import * as fs from 'node:fs/promises';
import { isLocalFilePath } from '../../shared/turnMedia';
import { isImageFile, parseImageCommand } from '../../shared/imageTools';
import { imageErrorText, imageHelpText, imageResultText, processImageFile } from '../convert/imageTools';
import { getLangCache, t } from '../i18n';
import { keptAttachmentPaths } from './turnAttachments';
import type { CommandResult } from './commandOutput';

export function desktopImageAttachments(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((file): file is string => typeof file === 'string' && isLocalFilePath(file) && isImageFile(file));
}

export async function desktopImageReply(
  prompt: string,
  attachments: string[],
  enabled: boolean,
  temporary: boolean,
  signal: AbortSignal,
): Promise<CommandResult> {
  const startedAt = Date.now();
  const command = parseImageCommand(prompt);
  const strings = getLangCache();
  const label = t(strings, 'chat.imageTools.name');
  const files: string[] = [];
  const imageSources: number[] = [];
  const imageRetries: string[] = [];
  const sources = enabled ? await keptAttachmentPaths(attachments, temporary) : [];

  async function reply(): Promise<string> {
    if (!enabled) return imageHelpText('disabled');
    if (!command || command.kind === 'invalid') return imageHelpText('invalid');
    if (command.kind === 'formats') return imageHelpText('formats');
    if (!sources.length) return imageHelpText('help');
    const lines: string[] = [];
    for (const [index, source] of sources.entries()) {
      signal.throwIfAborted();
      if (!source || !await fs.stat(source).then((stat) => stat.isFile(), () => false)) {
        lines.push(imageHelpText('missing'));
        continue;
      }
      if (command.kind !== 'convert') continue;
      try {
        const result = await processImageFile(source, command.options, signal);
        lines.push(imageResultText(result));
        files.push(result.path);
        imageSources.push(index);
        const { targetBytes, format } = command.options;
        const width = Math.max(1, Math.floor(result.width * 0.75));
        const height = Math.max(1, Math.floor(result.height * 0.75));
        imageRetries.push(!result.targetMet && targetBytes && (width < result.width || height < result.height)
          ? ['/image compress', format, `${width}x${height}`, `${targetBytes / 1_000}KB`].filter(Boolean).join(' ')
          : '');
      } catch (error) {
        signal.throwIfAborted();
        lines.push(imageErrorText(error));
      }
    }
    if (command.kind === 'help' && lines.length < sources.length) lines.push(imageHelpText('choose'));
    return lines.join('  \n');
  }

  const response = await reply();
  return {
    markdownOptions: {
      prompt, response, title: label, provider: label, providerLabel: t(strings, 'md.provider'),
      promptLabel: t(strings, 'md.prompt'), responseLabel: t(strings, 'md.response'), timestampLabel: t(strings, 'md.timestamp'),
    },
    startedAt, prompt, response, command: 'image', providerLabel: label,
    attachments: enabled ? attachments : [], attachmentFiles: sources, files, imageSources, imageRetries,
  };
}
