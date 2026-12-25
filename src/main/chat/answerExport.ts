import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { CaptureFormat, CaptureSettings, MarkdownCaptureRequest } from '../../shared/types';
import { cardStyleFromSettings, formatCardTime, mustShowPrompt } from '../../shared/captureCard';
import type { CaptureChart } from '../../shared/turnCharts';
import { resolveCardTitle } from '../../shared/markdownTitle';
import { writeFileAtomic } from '../atomicWrite';
import { captureMarkdownDocument } from '../capture';
import { renderWithinHeightLimit } from '../captureHeightLimit';
import { chatMediaDir, pruneChatMedia } from '../chatMedia';
import { config } from '../config';
import { buildSafeFileNameFromTitle, buildSnapshotFileName, getUniquePath } from '../files';
import { sendLog } from '../helpers';

export interface AnswerExportSource {
  markdown: string;
  title: string;
  prompt: string;
  provider: string;
  charts?: CaptureChart[];
}

export function buildAnswerCaptureRequest(
  source: AnswerExportSource,
  format: CaptureFormat,
  settings: CaptureSettings,
  exportedAt: string,
  locale: string,
): MarkdownCaptureRequest {
  const timestamp = formatCardTime(exportedAt, locale);
  const style = cardStyleFromSettings(settings);
  const { title, body } = resolveCardTitle(source.title, source.markdown);
  const prompt = source.prompt.trim();
  return {
    payload: {
      title,
      prompt,
      content: body,
      summary: '',
      provider: source.provider,
      timestamp,
      turns: [{ prompt, response: body, provider: source.provider, timestamp, ...(source.charts?.length ? { charts: source.charts } : {}) }],
    },
    options: {
      mode: 'save',
      format,
      fileName: title ? buildSafeFileNameFromTitle(title) : buildSnapshotFileName(),
      showPrompt: prompt !== '' && (mustShowPrompt(settings.cardLayout, 1) || settings.showPrompt),
      showContent: true,
      showProvider: settings.showProvider && source.provider !== '',
      showTimestamp: settings.showTimestamp,
      showTokens: false,
      width: style.width,
      margin: style.margin,
      cardOpacity: style.cardOpacity,
      background: style.background,
      cardTheme: style.cardTheme,
      cardLayout: settings.cardLayout,
      pixelRatio: style.pixelRatio,
      zip: false,
    },
  };
}

export interface ExportedAnswerFile {
  path: string;
  format: CaptureFormat;
}

export async function exportAnswerFile(source: AnswerExportSource, format: CaptureFormat, folder?: string): Promise<ExportedAnswerFile> {
  const request = buildAnswerCaptureRequest(source, format, config.captureSettings, new Date().toISOString(), config.locale);
  const result = await renderWithinHeightLimit(
    format,
    request.options.pixelRatio ?? 1,
    async (asFormat, pixelRatio) => ({
      asFormat,
      capture: await captureMarkdownDocument({ ...request, options: { ...request.options, format: asFormat, pixelRatio } }),
    }),
    '[Bot] Answer export',
  );
  const dir = folder ?? chatMediaDir();
  await fs.mkdir(dir, { recursive: true });
  const file = await getUniquePath(path.join(dir, `${request.options.fileName}.${result.capture.ext}`), '');
  await writeFileAtomic(file, result.capture.buffer);
  if (!folder) void pruneChatMedia().catch(() => {});
  sendLog(`🖼️ [Bot] ${result.asFormat.toUpperCase()} of an answer saved: ${path.basename(file)}`);
  return { path: file, format: result.asFormat };
}
