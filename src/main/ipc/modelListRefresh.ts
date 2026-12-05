import type { BrowserWindow } from 'electron';
import { PROVIDER_LABELS, PROVIDER_URLS } from '../../shared/types';
import { isModelCatalogStale } from '../../shared/modelCatalogFreshness';
import { config } from '../config';
import { sendLog } from '../helpers';
import { llmLane } from '../flow/lanes';
import { ensureWorkerWindow, isWorkerRevealed } from '../windows';
import { getAccountStatus } from '../providers/authStatus';

type ModelListProvider = 'gemini' | 'claude' | 'chatgpt' | 'perplexity';

export interface ModelListSource {
  provider: ModelListProvider;
  catalog: () => { updatedAt: string } | null;
  refresh: (worker: BrowserWindow) => Promise<void>;
  requireSignIn: boolean;
}

export async function refreshModelList(source: ModelListSource, force: boolean): Promise<void> {
  const { provider, catalog, refresh, requireSignIn } = source;
  if (config.hiddenProviders.includes(provider)) return;
  if (!force && !isModelCatalogStale(catalog())) return;
  if (requireSignIn && !(await getAccountStatus(provider))) return;
  await llmLane.runExclusive(async () => {
    if (!force && !isModelCatalogStale(catalog())) return;
    if (!force && isWorkerRevealed()) return;
    try {
      const worker = await ensureWorkerWindow(PROVIDER_URLS[provider]);
      if (worker) await refresh(worker);
    } catch (err) {
      sendLog(`⚠️ Could not read ${PROVIDER_LABELS[provider]}'s model list: ${err instanceof Error ? err.message : String(err)}`);
    }
  });
}
