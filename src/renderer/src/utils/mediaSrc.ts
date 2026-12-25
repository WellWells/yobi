import { turnMediaUrl } from '../../../shared/turnMedia';
import { WEB_API_PATH } from '../../../shared/webApp';
import { isWebClient } from './webClient';

const KEPT = 40;
const sentFromHere = new Map<string, string>();

export function keepSentFile(filePath: string, file: Blob): void {
  sentFromHere.set(filePath, URL.createObjectURL(file));
  for (const [oldest, url] of sentFromHere) {
    if (sentFromHere.size <= KEPT) return;
    sentFromHere.delete(oldest);
    URL.revokeObjectURL(url);
  }
}

export function mediaSrc(filePath: string): string {
  if (!isWebClient()) return turnMediaUrl(filePath);
  return sentFromHere.get(filePath) ?? `.${WEB_API_PATH}media?f=${encodeURIComponent(filePath)}`;
}
