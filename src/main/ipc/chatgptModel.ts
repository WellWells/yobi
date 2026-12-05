import { ipcMain } from 'electron';
import { IPC } from '../../shared/types';
import { trustedChatgptCatalog } from '../../shared/chatgptModels';
import type { ChatgptModelChoice, ChatgptModelState } from '../../shared/chatgptModels';
import { config } from '../config';
import { llmLane } from '../flow/lanes';
import { getWorkerWin } from '../windows';
import { getAccountStatus } from '../providers/authStatus';
import {
  getChatgptModelState,
  refreshChatgptModels,
  setChatgptModelChoice,
  syncChatgptModelIfParked,
} from '../providers/chatgptModelSync';
import { refreshModelList } from './modelListRefresh';

export function refreshChatgptModelList(force = false): Promise<void> {
  return refreshModelList(
    { provider: 'chatgpt', catalog: () => trustedChatgptCatalog(config.chatgptModelCatalog), refresh: refreshChatgptModels, requireSignIn: true },
    force,
  );
}

export function registerChatgptModelHandlers(): void {
  ipcMain.handle(IPC.CHATGPT_MODEL_GET, (): ChatgptModelState => getChatgptModelState());

  ipcMain.handle(IPC.CHATGPT_MODEL_SET, (_event, patch: Partial<ChatgptModelChoice> | undefined): ChatgptModelState => {
    const state = setChatgptModelChoice(patch ?? {});
    void llmLane.runExclusive(async () => {
      if (await getAccountStatus('chatgpt')) await syncChatgptModelIfParked(getWorkerWin());
    });
    return state;
  });

  ipcMain.handle(IPC.CHATGPT_MODEL_REFRESH, async (): Promise<ChatgptModelState> => {
    await refreshChatgptModelList();
    return getChatgptModelState();
  });
}
