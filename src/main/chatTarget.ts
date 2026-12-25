import { IPC, isByokTargetUrl } from '../shared/types';
import { config, saveConfig } from './config';
import { llmLane } from './flow/lanes';
import { normalizeAiUrl, sendLog, sendToRenderer } from './helpers';
import { getProviderLabel } from './providers';
import { getWorkerWin } from './windows';

export function setChatTarget(nextUrl: string): string {
  config.targetUrl = normalizeAiUrl(nextUrl);
  saveConfig({ targetUrl: config.targetUrl });
  const kept = config.targetUrl;
  if (!isByokTargetUrl(kept)) {
    void llmLane.runExclusive(async () => {
      const worker = getWorkerWin();
      if (!worker || worker.isDestroyed() || config.targetUrl !== kept) return;
      await worker.loadURL(kept).catch(() => undefined);
    });
  }
  sendLog(`🌐 AI target updated: ${getProviderLabel(kept)}`);
  sendToRenderer(IPC.AI_URL_CHANGED, kept);
  return kept;
}
