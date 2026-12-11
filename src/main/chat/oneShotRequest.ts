import { config, saveConfig } from '../config';
import { llmLane } from '../flow/lanes';
import { getLangCache, localizeUserFacingError } from '../i18n';
import { preparePromptForProvider, runAutomation } from '../providers';
import { runByokCompletion } from '../providers/byokClient';
import { ensureWorkerWindow } from '../windows';
import { workerTurn } from '../flow/workerTurn';
import type { OneShotIo, OneShotPhase } from './oneShot';

export function quickActionModelUrl(): string {
  return config.writingToolsUrl.trim() || config.targetUrl;
}

export function rememberQuickActionModel(providerUrl: string): void {
  if (providerUrl === quickActionModelUrl()) return;
  config.writingToolsUrl = providerUrl;
  saveConfig({ writingToolsUrl: providerUrl });
}

export function oneShotIo(signal: AbortSignal, onProgress: (phase: OneShotPhase) => void): OneShotIo {
  return {
    byokBudgetChars: config.byokContextBudgetChars,
    signal,
    onProgress,
    laneBusy: () => llmLane.busy,
    runBrowser: (providerUrl, prompt, onStart) => workerTurn(providerUrl, signal, () => {
      onStart();
      return ensureWorkerWindow(providerUrl, 'automation');
    }, async (worker) => {
      const prepared = preparePromptForProvider(prompt, providerUrl, { refuseCut: true });
      const automated = await runAutomation(worker, prepared.prompt, config.responseTimeout, providerUrl);
      return automated.response;
    }),
    runByok: async (providerUrl, prompt) => {
      const { response } = await runByokCompletion(providerUrl, prompt, config.responseTimeout, signal);
      return response;
    },
    describeError: (err) => localizeUserFacingError(err instanceof Error ? err.message : String(err), getLangCache()),
  };
}
