import { IPC, isByokTargetUrl } from '../shared/types';
import { config, saveConfig } from './config';
import { llmLane } from './flow/lanes';
import { normalizeAiUrl, sendLog, sendToRenderer } from './helpers';
import { getProviderLabel } from './providers';
import { getWorkerWin } from './windows';

export function setChatTarget(nextUrl: string): string {
  const normalized = normalizeAiUrl(nextUrl);
  config.targetUrl = normalized;
  saveConfig({ targetUrl: normalized });
  if (!isByokTargetUrl(normalized)) {
    void llmLane.runExclusive(async () => {
      const worker = getWorkerWin();
      if (!worker || worker.isDestroyed() || config.targetUrl !== normalized) return;
      await worker.loadURL(normalized).catch(() => undefined);
    });
  }
  sendLog(`🌐 AI target updated: ${getProviderLabel(normalized)}`);
  sendToRenderer(IPC.AI_URL_CHANGED, normalized);
  return normalized;
}
