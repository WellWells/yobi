import type { CaptureFormat } from '../shared/types';
import { sendLog } from './helpers';

const HEIGHT_LIMIT_MARKER = 'height exceeds limits';

export function isHeightLimitError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err ?? '');
  return message.toLowerCase().includes(HEIGHT_LIMIT_MARKER);
}

export async function renderWithinHeightLimit<T>(
  format: CaptureFormat,
  pixelRatio: number,
  render: (format: CaptureFormat, pixelRatio: number) => Promise<T>,
  label: string,
): Promise<T> {
  try {
    return await render(format, pixelRatio);
  } catch (err) {
    if (format === 'pdf' || !isHeightLimitError(err)) throw err;
  }
  if (pixelRatio > 1) {
    sendLog(`⚠️ ${label}: ${format.toUpperCase()} at ${pixelRatio}x exceeds the image height limit — retrying at 1x`);
    try {
      return await render(format, 1);
    } catch (err) {
      if (!isHeightLimitError(err)) throw err;
    }
  }
  sendLog(`⚠️ ${label}: ${format.toUpperCase()} exceeds the image height limit — re-rendering as PDF`);
  return render('pdf', pixelRatio);
}
