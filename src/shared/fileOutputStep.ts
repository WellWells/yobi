import type { SkillType } from './types';
import { parseStickerInput } from './stickerStore';
import { isShareLinkFormat } from './shareFormat';
import { isCaptureFormat, parseLlmExportFormats } from './captureFormats';

export { isCaptureFormat, parseLlmExportFormats };

export function isFileOutputStep(type: SkillType, config: Record<string, string>): boolean {
  if (type === 'capture') return true;
  if (type === 'share') return !isShareLinkFormat(config.format);
  if (type === 'file_write') return true;
  if (type === 'file_download') return true;
  if (type === 'youtube_download') return true;
  if (type === 'x_media') return true;
  if (type === 'sticker_store') return parseStickerInput(config.input ?? '')?.pick === 'zip';
  if (type === 'llm') return parseLlmExportFormats(config.exportFormat).length > 0;
  return false;
}
