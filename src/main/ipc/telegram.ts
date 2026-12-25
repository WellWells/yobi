import { ipcMain } from 'electron';
import { IPC } from '../../shared/types';
import { clearStoredSecret, config, saveConfig } from '../config';
import { normalizeLlmDirect } from '../configNormalizers';
import { sendLog } from '../helpers';
import { buildTelegramSettingsSnapshot } from '../telegramBridge';
import { forgetChannel } from '../telegram';
import { forgetBotChat } from '../botDirectory';
import { issueTelegramPairingCode, revokeTelegramPairingCode, unpairTelegramAccount } from '../telegramAccounts';
import { applyBotEnabled } from './botSwitch';
import { applyTelegramReplaceLink } from './settingsApply';
import { registerTelegramLargeUploadHandlers } from './telegramLargeUpload';
import type { IpcContext } from './context';

function registerSyncSetting(
  ctx: IpcContext,
  channel: string,
  mutate: (value: unknown) => void,
  failure: string,
): void {
  ipcMain.handle(channel, async (_event, value: unknown) => {
    mutate(value);
    saveConfig({ telegram: config.telegram });
    try {
      await ctx.telegramRuntime.syncWithConfig();
      return true;
    } catch (err: unknown) {
      sendLog(`⚠️ ${failure}: ${(err as Error).message}`);
      return false;
    }
  });
}

export function registerTelegramHandlers(ctx: IpcContext): void {
  ipcMain.handle(IPC.GET_TELEGRAM_SETTINGS, () => buildTelegramSettingsSnapshot());
  registerTelegramLargeUploadHandlers();

  ipcMain.handle(IPC.UPDATE_TELEGRAM_ENABLED, async (_event, value: unknown) => (await applyBotEnabled('telegram', value, ctx.telegramRuntime)).ok);

  ipcMain.handle(IPC.UPDATE_TELEGRAM_BOT_TOKEN, async (_event, token: string) => {
    const nextToken = (token ?? '').trim();
    if (!nextToken) clearStoredSecret('telegram', '', 'botToken');
    config.telegram.botToken = nextToken;
    saveConfig({ telegram: config.telegram });
    if (!config.telegram.enabled) {
      sendLog(`Telegram bot token ${nextToken ? 'updated' : 'cleared'}`);
      return { ok: true as const };
    }
    try {
      await ctx.telegramRuntime.syncWithConfig();
      sendLog('Telegram bot token updated');
      return { ok: true as const };
    } catch (err: unknown) {
      const message = (err as Error).message;
      sendLog(`⚠️ Telegram token update failed: ${message}`);
      return { ok: false as const, message };
    }
  });

  registerSyncSetting(
    ctx,
    IPC.UPDATE_TELEGRAM_ALLOW_GROUP_COMMANDS,
    (value) => { config.telegram.allowGroupCommands = Boolean(value); },
    'Failed to update Telegram group setting',
  );

  ipcMain.handle(IPC.UPDATE_TELEGRAM_REPLACE_LINK_MESSAGE, (_event, value: unknown) => {
    applyTelegramReplaceLink(value);
    return true;
  });

  ipcMain.handle(IPC.UPDATE_TELEGRAM_LLM_DIRECT, (_event, value: unknown) => {
    config.telegram.llmDirect = normalizeLlmDirect(value);
    saveConfig({ telegram: config.telegram });
    return true;
  });

  ipcMain.handle(IPC.GENERATE_TELEGRAM_PAIRING_CODE, () => issueTelegramPairingCode());

  ipcMain.handle(IPC.REVOKE_TELEGRAM_PAIRING_CODE, (_event, code: string) => {
    revokeTelegramPairingCode(code);
    return true;
  });

  ipcMain.handle(IPC.UNPAIR_TELEGRAM_USER, async (_event, userId: number) => (
    unpairTelegramAccount(Number(userId), () => ctx.telegramRuntime.refreshBotCommands())
  ));

  ipcMain.handle(IPC.FORGET_TELEGRAM_CHANNEL, async (_event, chatId: number) => {
    const numericChatId = Number(chatId);
    if (!Number.isFinite(numericChatId) || numericChatId === 0) return false;
    config.telegram.channels = forgetChannel(config.telegram.channels, numericChatId);
    saveConfig({ telegram: config.telegram });
    await forgetBotChat('telegram', String(numericChatId));
    return true;
  });
}
