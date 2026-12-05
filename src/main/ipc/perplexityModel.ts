import { ipcMain } from 'electron';
import { IPC } from '../../shared/types';
import type { PerplexityModelChoice, PerplexityModelState } from '../../shared/perplexityModels';
import { config } from '../config';
import { llmLane } from '../flow/lanes';
import { getWorkerWin } from '../windows';
import { getAccountStatus } from '../providers/authStatus';
import {
  clearPerplexityModels,
  getPerplexityModelState,
  refreshPerplexityModels,
  setPerplexityModelChoice,
  syncPerplexityModelIfParked,
} from '../providers/perplexityModelSync';
import { refreshModelList } from './modelListRefresh';

export async function refreshPerplexityModelList(force = false): Promise<void> {
  if (!(await getAccountStatus('perplexity'))) {
    clearPerplexityModels();
    return;
  }
  return refreshModelList(
    {
      provider: 'perplexity',
      catalog: () => config.perplexityModelCatalog,
      refresh: (worker) => refreshPerplexityModels(worker, force),
      requireSignIn: true,
    },
    force,
  );
}

export function registerPerplexityModelHandlers(): void {
  ipcMain.handle(IPC.PERPLEXITY_MODEL_GET, (): PerplexityModelState => getPerplexityModelState());

  ipcMain.handle(IPC.PERPLEXITY_MODEL_SET, (_event, patch: Partial<PerplexityModelChoice> | undefined): PerplexityModelState => {
    const state = setPerplexityModelChoice(patch ?? {});
    void llmLane.runExclusive(() => syncPerplexityModelIfParked(getWorkerWin()));
    return state;
  });

  ipcMain.handle(IPC.PERPLEXITY_MODEL_REFRESH, async (): Promise<PerplexityModelState> => {
    await refreshPerplexityModelList();
    return getPerplexityModelState();
  });
}
