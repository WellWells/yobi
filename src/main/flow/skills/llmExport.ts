import * as fs from 'node:fs/promises';
import { prepareImageOutput } from '../../convert/imageTools';
import type { CaptureFormat, MarkdownCapturePayload } from '../../../shared/types';
import { CAPTURE_WIDTHS } from '../../../shared/types';
import { cardStyleFromSettings, formatCardTime } from '../../../shared/captureCard';
import { resolveCardTitle } from '../../../shared/markdownTitle';
import { config as appConfig } from '../../config';
import { getProviderLabel } from '../../providers';
import { renderWithinHeightLimit } from '../../captureHeightLimit';
import { sendLog } from '../../helpers';
import { FlowAbortError, withAbort } from '../runtime';
import type { FlowExecutorDeps } from '../types';

export async function exportLlmAnswer(
  config: Record<string, string>,
  deps: FlowExecutorDeps,
  answer: string,
  providerUrl: string,
  formats: readonly CaptureFormat[],
  files: Record<CaptureFormat, string>,
  signal?: AbortSignal,
): Promise<string> {
  if (!deps.captureMarkdown) {
    throw new Error('LLM export requires captureMarkdown dependency');
  }
  const { title, body } = resolveCardTitle(config.exportTitle ?? '', answer);
  const style = cardStyleFromSettings(appConfig.captureSettings, config.palette ?? '');
  const requestedWidth = CAPTURE_WIDTHS.find((value) => String(value) === (config.exportWidth ?? '').trim());
  const exportOptions = {
    fileName: (config.exportFileName ?? '').trim(),
    showProvider: config.exportShowProvider !== 'false',
    showTimestamp: config.exportShowTimestamp !== 'false',
    showTokens: false,
    cardTheme: style.cardTheme,
    width: requestedWidth ?? style.width,
    margin: style.margin,
    cardOpacity: style.cardOpacity,
    pixelRatio: style.pixelRatio,
  };
  const provider = getProviderLabel(providerUrl);
  const timestamp = formatCardTime(new Date().toISOString(), appConfig.locale);
  const payload: MarkdownCapturePayload = {
    title,
    prompt: '',
    content: body,
    summary: '',
    provider,
    timestamp,
    turns: [{ prompt: '', response: body, provider, timestamp }],
  };
  const capture = deps.captureMarkdown;
  let filePath = '';
  for (const requestedFormat of formats) {
    filePath = await renderWithinHeightLimit(
      requestedFormat,
      exportOptions.pixelRatio ?? 1,
      async (format, pixelRatio) => {
        if (signal?.aborted) throw new FlowAbortError();
        if (files[format]) return files[format];
        const pending = capture(payload, format, style.background, { ...exportOptions, pixelRatio, ...(signal ? { signal } : {}) });
        const generated = await withAbort(pending, signal).catch((err: unknown) => {
          if (err instanceof FlowAbortError) {
            pending.then((late) => fs.rm(late, { force: true })).catch(() => {});
          }
          throw err;
        });
        const output = format !== 'pdf' && config.imageCompression
          ? await prepareImageOutput(generated, config.imageCompression, signal) : generated;
        files[format] = output;
        sendLog(`🖼️ [Flow] LLM export generated: ${output}`);
        return output;
      },
      '[Flow] LLM export',
    );
  }
  return filePath;
}
