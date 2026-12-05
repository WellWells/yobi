import { ipcMain } from 'electron';
import { IPC } from '../../shared/types';
import { claudeOptionsUnknown } from '../../shared/claudeModels';
import type { ClaudeModelChoice, ClaudeModelState } from '../../shared/claudeModels';
import { config } from '../config';
import { llmLane } from '../flow/lanes';
import { getWorkerWin } from '../windows';
import {
  getClaudeModelState,
  refreshClaudeModels,
  setClaudeModelChoice,
  syncClaudeModelIfParked,
} from '../providers/claudeModelSync';
import { refreshModelList } from './modelListRefresh';

export function refreshClaudeModelList(force = false): Promise<void> {
  return refreshModelList(
    { provider: 'claude', catalog: () => config.claudeModelCatalog, refresh: refreshClaudeModels, requireSignIn: true },
    force,
  );
}

export function registerClaudeModelHandlers(): void {
  ipcMain.handle(IPC.CLAUDE_MODEL_GET, (): ClaudeModelState => getClaudeModelState());

  ipcMain.handle(IPC.CLAUDE_MODEL_SET, (_event, patch: Partial<ClaudeModelChoice> | undefined): ClaudeModelState => {
    const state = setClaudeModelChoice(patch ?? {});
    if (claudeOptionsUnknown(state)) {
      void refreshClaudeModelList(true);
      return state;
    }
    void llmLane.runExclusive(() => syncClaudeModelIfParked(getWorkerWin()));
    return state;
  });

  ipcMain.handle(IPC.CLAUDE_MODEL_REFRESH, async (): Promise<ClaudeModelState> => {
    await refreshClaudeModelList();
    return getClaudeModelState();
  });
}
