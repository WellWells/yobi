import { ipcMain } from 'electron';
import { IPC, isBotPlatform, isSocketBotPlatform } from '../../shared/types';
import type { BotPlatform } from '../../shared/types';
import { config } from '../config';
import { listBotByokCommands } from '../bootstrap/botCommands';
import { applyBotByokCommands, applyBuiltinCommands, applyProviderCommands, setSettingsContext } from './settingsApply';
import type { IpcContext } from './context';

function botRuntime(ctx: IpcContext, platform: BotPlatform): { reconnect: () => Promise<void> } {
  if (isSocketBotPlatform(platform)) return ctx.socketBots[platform];
  return platform === 'telegram' ? ctx.telegramRuntime : ctx.lineRuntime;
}

export function registerBotHandlers(ctx: IpcContext): void {
  setSettingsContext(ctx);
  ipcMain.handle(IPC.BOT_RECONNECT, async (_event, raw: unknown) => {
    if (typeof raw !== 'string' || !isBotPlatform(raw)) return;
    await botRuntime(ctx, raw).reconnect().catch(() => undefined);
  });

  ipcMain.handle(IPC.GET_BOT_PROVIDER_COMMANDS, () => config.providerCommands);

  ipcMain.handle(IPC.UPDATE_BOT_PROVIDER_COMMANDS, (_event, value: unknown) => applyProviderCommands(value));

  ipcMain.handle(IPC.GET_BOT_BUILTIN_COMMANDS, () => config.builtinCommands);

  ipcMain.handle(IPC.UPDATE_BOT_BUILTIN_COMMANDS, (_event, value: unknown) => applyBuiltinCommands({
    ...(value && typeof value === 'object' ? value : {}),
    imageToolsEnabled: config.builtinCommands.imageToolsEnabled,
  }));

  ipcMain.handle(IPC.GET_BOT_BYOK_COMMANDS, () =>
    listBotByokCommands(() => ctx.flowManager ?? null));

  ipcMain.handle(IPC.UPDATE_BOT_BYOK_COMMANDS, async (_event, id: unknown, enabled: unknown) => {
    const key = typeof id === 'string' ? id.trim() : '';
    if (!key) return false;
    const next = { ...config.botByokCommands };
    if (enabled === false) next[key] = false;
    else delete next[key];
    return applyBotByokCommands(next);
  });
}
