import { ipcMain } from 'electron';
import { IPC } from '../../shared/types';
import type { LineChatListResult, LineChatOption, LineCredentialsUpdate, LineSelfTargetListResult } from '../../shared/types';
import { config, saveConfig } from '../config';
import { normalizeLlmDirect } from '../configNormalizers';
import { sendLog } from '../helpers';
import { getLangCache, t } from '../i18n';
import { namedChats } from '../line/reader';
import { MAX_LIMIT } from '../line/schema';
import { buildLineSettingsSnapshot } from '../lineBridge';
import { issueLineAccountCode, revokeLineAccountCode, unpairLineAccount } from '../lineAccounts';
import type { IpcContext } from './context';
import type { ChatSummary } from '../line/reader';
import { appLinePcInUse, flowLineAccount, resolveAppLineAccount } from '../line/flowLineAccount';
import { localizeStepError } from '../flow/userError';
import { linePcMissing, noLinePc } from '../flow/skills/lineStepAccount';

function chatRows(chats: ChatSummary[]): LineChatOption[] {
  return namedChats(chats).map((chat) => ({ id: chat.chat_id, name: chat.name, type: chat.type }));
}

async function onPc<T>(read: Promise<T>): Promise<T> {
  return read.catch(async (err: unknown) => {
    throw await linePcMissing(err);
  });
}

async function stepAccount(raw: unknown): Promise<string | null> {
  const account = await flowLineAccount(typeof raw === 'string' ? raw : '', resolveAppLineAccount, appLinePcInUse);
  return account?.id ?? null;
}

export function registerLineHandlers(ctx: IpcContext): void {
  ipcMain.handle(IPC.GET_LINE_SETTINGS, () => buildLineSettingsSnapshot());

  ipcMain.handle(IPC.UPDATE_LINE_ENABLED, async (_event, value: unknown) => {
    config.line.enabled = Boolean(value);
    saveConfig({ line: config.line });
    try {
      await ctx.lineRuntime.syncWithConfig();
      sendLog(`LINE bot ${config.line.enabled ? 'enabled' : 'disabled'}`);
      return { ok: true as const };
    } catch (err: unknown) {
      const message = (err as Error).message;
      sendLog(`⚠️ Failed to update LINE runtime: ${message}`);
      return { ok: false as const, message };
    }
  });

  ipcMain.handle(IPC.UPDATE_LINE_CREDENTIALS, async (_event, creds: LineCredentialsUpdate) => {
    const nextToken = typeof creds?.channelAccessToken === 'string' ? creds.channelAccessToken.trim() : '';
    const nextSecret = typeof creds?.channelSecret === 'string' ? creds.channelSecret.trim() : '';
    if (nextToken) config.line.channelAccessToken = nextToken;
    if (nextSecret) config.line.channelSecret = nextSecret;
    saveConfig({ line: config.line });
    if (!config.line.enabled) {
      sendLog('LINE credentials updated');
      return { ok: true as const };
    }
    try {
      await ctx.lineRuntime.syncWithConfig();
      sendLog('LINE credentials updated');
      return { ok: true as const };
    } catch (err: unknown) {
      const message = (err as Error).message;
      sendLog(`⚠️ LINE credentials update failed: ${message}`);
      return { ok: false as const, message };
    }
  });

  ipcMain.handle(IPC.UPDATE_LINE_PORT, async (_event, value: unknown) => {
    const port = Number(value);
    if (!Number.isFinite(port) || port <= 0 || port > 65_535) {
      return { ok: false as const, message: 'invalid port' };
    }
    config.line.port = Math.floor(port);
    saveConfig({ line: config.line });
    try {
      await ctx.lineRuntime.syncWithConfig();
      return { ok: true as const };
    } catch (err: unknown) {
      const message = (err as Error).message;
      sendLog(`⚠️ LINE port update failed: ${message}`);
      return { ok: false as const, message };
    }
  });

  ipcMain.handle(IPC.UPDATE_LINE_LLM_DIRECT, (_event, value: unknown) => {
    config.line.llmDirect = normalizeLlmDirect(value);
    saveConfig({ line: config.line });
    return { ok: true as const, snapshot: buildLineSettingsSnapshot() };
  });

  ipcMain.handle(IPC.GENERATE_LINE_PAIRING_CODE, () => {
    issueLineAccountCode();
    return { ok: true as const, snapshot: buildLineSettingsSnapshot() };
  });

  ipcMain.handle(IPC.REVOKE_LINE_PAIRING_CODE, (_event, code: unknown) => {
    revokeLineAccountCode(String(code ?? ''));
    return { ok: true as const, snapshot: buildLineSettingsSnapshot() };
  });

  ipcMain.handle(IPC.UNPAIR_LINE_USER, (_event, userId: unknown) => {
    unpairLineAccount(String(userId ?? ''));
    return { ok: true as const, snapshot: buildLineSettingsSnapshot() };
  });

  ipcMain.handle(IPC.LIST_LINE_CHATS, async (_event, account: unknown): Promise<LineChatListResult> => {
    if (!config.lineReaderEnabled) {
      return { ok: false, reason: 'disabled', message: t(getLangCache(), 'lineRead.picker.disabled') };
    }
    try {
      const native = await stepAccount(account);
      if (!native) {
        const { getSharedLineService } = await import('../line/sharedService');
        return { ok: true, chats: chatRows((await onPc(getSharedLineService().getReader())).listChats({ limit: MAX_LIMIT })) };
      }
      const { lineTargetStore } = await import('../lineSelf/targetStore');
      const { reader, close } = await (await lineTargetStore(native)).openFresh();
      try {
        return { ok: true, chats: chatRows(reader.listChats({ limit: MAX_LIMIT })) };
      } finally {
        close();
      }
    } catch (err: unknown) {
      const message = (err as Error).message;
      sendLog(`⚠️ Failed to list LINE chats: ${message}`);
      return { ok: false, reason: 'error', message: localizeStepError(err, getLangCache()) };
    }
  });

  ipcMain.handle(IPC.LIST_LINE_SELF_TARGETS, async (_event, account: unknown): Promise<LineSelfTargetListResult> => {
    const strings = getLangCache();
    if (!config.lineReaderEnabled) return { ok: false, reason: 'disabled', message: t(strings, 'lineRead.picker.disabled') };
    try {
      const native = await stepAccount(account);
      if (!native && process.platform !== 'win32') return { ok: false, reason: 'error', message: localizeStepError(await noLinePc('not Windows'), strings) };
      const [{ lineTargetStore }, { listLineSelfTargets }] = await Promise.all([
        import('../lineSelf/targetStore'),
        import('../lineSelf/targets'),
      ]);
      const listed = listLineSelfTargets(await lineTargetStore(native ?? ''));
      return { ok: true, ...(await (native ? listed : onPc(listed))) };
    } catch (err: unknown) {
      const message = (err as Error).message;
      sendLog(`⚠️ Failed to list LINE PC recipients: ${message}`);
      return { ok: false, reason: 'error', message: localizeStepError(err, strings) };
    }
  });

  ipcMain.handle(IPC.REFRESH_LINE_ACCOUNT, async () => {
    try {
      await ctx.lineRuntime.refreshAccount();
      return { ok: true as const };
    } catch (err: unknown) {
      const message = (err as Error).message;
      sendLog(`⚠️ LINE account refresh failed: ${message}`);
      return { ok: false as const, message };
    }
  });
}
