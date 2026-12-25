import type { CaptureFormat } from './types';

export function isCaptureFormat(value: string | undefined): value is CaptureFormat {
  return value === 'png' || value === 'webp' || value === 'pdf';
}

export function parseLlmExportFormats(value: string | undefined): CaptureFormat[] {
  return [...new Set((value ?? '').split(',').map((format) => format.trim()).filter(isCaptureFormat))];
}
