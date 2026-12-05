import { ipcMain } from 'electron';
import { IPC } from '../../shared/types';
import type { GeminiModelChoice, GeminiModelState } from '../../shared/geminiModels';
import { config } from '../config';
import { llmLane } from '../flow/lanes';
import { getWorkerWin } from '../windows';
import {
  getGeminiModelState,
  refreshGeminiModels,
  setGeminiModelChoice,
  syncGeminiModelIfParked,
} from '../providers/geminiModelSync';
import { trustedGeminiCatalog } from '../providers/geminiModelScript';
import { refreshModelList } from './modelListRefresh';

export function refreshGeminiModelList(force = false): Promise<void> {
  return refreshModelList(
    {
      provider: 'gemini',
      catalog: () => trustedGeminiCatalog(config.geminiModelCatalog),
      refresh: (worker) => refreshGeminiModels(worker, force),
      requireSignIn: false,
    },
    force,
  );
}

export function registerGeminiModelHandlers(): void {
  ipcMain.handle(IPC.GEMINI_MODEL_GET, (): GeminiModelState => getGeminiModelState());

  ipcMain.handle(IPC.GEMINI_MODEL_SET, (_event, patch: Partial<GeminiModelChoice> | undefined): GeminiModelState => {
    const state = setGeminiModelChoice(patch ?? {});
    void llmLane.runExclusive(() => syncGeminiModelIfParked(getWorkerWin()));
    return state;
  });

  ipcMain.handle(IPC.GEMINI_MODEL_REFRESH, async (): Promise<GeminiModelState> => {
    await refreshGeminiModelList();
    return getGeminiModelState();
  });
}
