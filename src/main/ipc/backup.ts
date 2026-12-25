import { ipcMain, app } from 'electron';
import * as path from 'node:path';
import { BOT_PLATFORMS, IPC } from '../../shared/types';
import type {
  BackupCategoryId,
  BackupExportResult,
  BackupImportResult,
  RestorePointInfo,
  SettingsSnapshot,
} from '../../shared/types';
import {
  BackupTooLargeError,
  BackupUnreadableError,
  NotKeptError,
  RestoreBusyError,
  buildBackupBaseName,
  buildBackupZip,
  forgetRestorePoint,
  getCategoryInfos,
  inspectBackup,
  listRestorePoints,
  restoreKeepingCurrent,
  stripRestorePoints,
  undoRestore,
} from '../backup';
import type { RestoreDeps } from '../backup';
import { endWithdrawnBotWork } from '../botPermissions';
import { sendLog, sendToRenderer, startBrowsersOver } from '../helpers';
import { listOutputFiles } from '../files';
import { buildSettingsSnapshot, showSaveDialogForWin } from './context';
import { applyImportedConfigLiveEffects } from './settings';
import { followRestoredKnowledgeBases } from './knowledge';
import { settleFilledInRegionHotkey } from '../regionHotkeyDefault';
import { loadFlowsFromDisk, saveFlowsToDisk } from '../flow/flowPersistence';
import { getFlowFolderStore } from '../flow/flowFolders';
import { listSkills } from '../agentSkills/skillStore';
import { announceUserMemory } from '../memory';
import { announceBotPermissionsChanged } from './botPermissions';
import type { IpcContext } from './context';

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : 'unknown error';
}

export function registerBackupHandlers(ctx: IpcContext): void {
  ipcMain.handle(IPC.BACKUP_CATEGORIES, () => getCategoryInfos());

  ipcMain.handle(
    IPC.BACKUP_EXPORT,
    async (_event, categories: BackupCategoryId[], namePrefix?: string): Promise<BackupExportResult> => {
      try {
        const requested = Array.isArray(categories) ? categories : [];
        if (requested.length === 0) return { ok: false, error: 'empty' };

        const baseName = buildBackupBaseName(namePrefix?.trim() || undefined);
        const defaultPath = path.join(app.getPath('documents'), `${baseName}.zip`);
        const result = await showSaveDialogForWin(ctx.getMainWin(), {
          defaultPath,
          filters: [{ name: 'Zip', extensions: ['zip'] }],
        });
        if (result.canceled || !result.filePath) return { ok: false, canceled: true };

        const included = await buildBackupZip(requested, result.filePath);
        sendLog(`💾 Backup exported (${included.join(', ') || 'nothing'}) → ${result.filePath}`);
        return { ok: included.length > 0, path: result.filePath };
      } catch (err: unknown) {
        const message = errMsg(err);
        sendLog(`⚠️ Backup export failed: ${message}`);
        if (err instanceof BackupUnreadableError) return { ok: false, error: 'unreadable', unreadable: err.files };
        if (err instanceof BackupTooLargeError) return { ok: false, error: 'too-large', tooLarge: err.category };
        return { ok: false, error: message };
      }
    },
  );

  ipcMain.handle(IPC.BACKUP_INSPECT, (_event, zipPath: string) => inspectBackup(zipPath));

  ipcMain.handle(
    IPC.BACKUP_IMPORT,
    (_event, zipPath: string, categories: BackupCategoryId[]): Promise<BackupImportResult> => {
      const requested = Array.isArray(categories) ? categories : [];
      if (!zipPath || requested.length === 0) return Promise.resolve({ ok: false, restored: [], error: 'empty' });
      return runRestore(ctx, 'Backup restored', (deps) => restoreKeepingCurrent(zipPath, requested, deps));
    },
  );

  ipcMain.handle(IPC.RESTORE_POINT_LIST, async (): Promise<RestorePointInfo[]> => (await offeredRestorePoints()) ?? []);

  ipcMain.handle(IPC.RESTORE_POINT_APPLY, (_event, id: unknown): Promise<BackupImportResult> => (
    runRestore(ctx, 'Put back what was here before a restore', (deps) => undoRestore(id, deps))
  ));

  ipcMain.handle(IPC.RESTORE_POINT_DELETE, async (_event, id: unknown): Promise<boolean> => {
    const went = await forgetRestorePoint(id).catch((err: unknown) => {
      sendLog(`⚠️ Could not delete the data kept from before a restore: ${errMsg(err)}`);
      return null;
    });
    const left = await broadcastRestorePoints();
    if (went !== false) return went === true;
    return left !== null && !left.some((point) => point.id === id);
  });
}

function offeredRestorePoints(): Promise<RestorePointInfo[] | null> {
  return listRestorePoints().catch((err: unknown): null => {
    sendLog(`⚠️ ${errMsg(err)}`);
    return null;
  });
}

export async function broadcastRestorePoints(): Promise<RestorePointInfo[] | null> {
  const points = await offeredRestorePoints();
  if (points) sendToRenderer(IPC.RESTORE_POINTS_CHANGED, points);
  return points;
}

export async function forgetConversationCopies(): Promise<void> {
  let touched = 1;
  try {
    touched = await stripRestorePoints(['outputs', 'history']);
  } finally {
    if (touched > 0) await broadcastRestorePoints();
  }
}

type Restored = NonNullable<Awaited<ReturnType<typeof undoRestore>>>;

async function afterRestore(what: string, work: () => unknown): Promise<void> {
  try {
    await work();
  } catch (err: unknown) {
    sendLog(`⚠️ After a restore, ${what} failed: ${errMsg(err)}`);
  }
}

async function bringInLine(ctx: IpcContext, applied: Restored, flowsRestored: boolean): Promise<SettingsSnapshot | undefined> {
  const { restored, importedConfig } = applied;
  await afterRestore('having the browsers start over', startBrowsersOver);

  if (importedConfig) await afterRestore('settling the region hotkey', () => settleFilledInRegionHotkey(loadFlowsFromDisk));
  if (restored.includes('skills')) {
    await afterRestore('listing the skills', async () => sendToRenderer(IPC.SKILLS_CHANGED, await listSkills()));
  }
  if (flowsRestored) await afterRestore('letting go of the flow triggers', () => ctx.flowManager?.releaseTriggers());
  let snapshot: SettingsSnapshot | undefined;
  if (importedConfig) {
    await afterRestore('applying the settings', () => applyImportedConfigLiveEffects(importedConfig, ctx));
    await afterRestore('telling the pages', () => {
      sendToRenderer(IPC.BYOK_CHANGED);
      sendToRenderer(IPC.AI_URL_CHANGED, importedConfig.targetUrl);
    });
    await afterRestore('showing the settings', () => { snapshot = buildSettingsSnapshot(); });
    await afterRestore('reading the knowledge bases', followRestoredKnowledgeBases);
  }
  if (importedConfig || restored.includes('userMemory')) {
    await afterRestore('ending the bot work that lost its rights', () => (
      Promise.all(BOT_PLATFORMS.map((platform) => endWithdrawnBotWork(platform)))
    ));
  }
  if (flowsRestored) {
    await afterRestore('resuming the flows', () => ctx.flowManager?.resume());
    await afterRestore('reloading the flow folders', () => getFlowFolderStore()?.reload());
  }
  if (restored.includes('outputs')) {
    await afterRestore('listing the conversations', async () => sendToRenderer(IPC.FILE_LIST, await listOutputFiles()));
  }
  if (restored.includes('userMemory')) {
    await afterRestore('showing the memory', announceUserMemory);
    await afterRestore('listing the Telegram commands', () => announceBotPermissionsChanged(ctx, 'telegram'));
  }
  await afterRestore('having the browsers start over', startBrowsersOver);
  return snapshot;
}

async function runRestore(
  ctx: IpcContext,
  what: string,
  work: (deps: RestoreDeps) => Promise<Restored | null>,
): Promise<BackupImportResult> {
  try {
    let flowsRestored = false;
    let snapshot: SettingsSnapshot | undefined;
    const applied = await work({
      replaceFlows: async (flows) => {
        await (ctx.flowManager ? ctx.flowManager.replaceAll(flows) : saveFlowsToDisk(flows));
        flowsRestored = true;
      },
      applied: async (result) => {
        snapshot = await bringInLine(ctx, result, flowsRestored);
      },
    });
    if (!applied) return { ok: false, restored: [], error: 'gone' };
    const { restored, failed, stranded, flowsPaused, lostSecrets, foldersNotWritten } = applied;

    sendLog(`📥 ${what}: ${restored.join(', ') || 'nothing'}`);
    return { ok: restored.length > 0 && failed.length === 0, restored, failed, stranded, snapshot, flowsPaused, ...(lostSecrets ? { lostSecrets } : {}), ...(foldersNotWritten ? { foldersNotWritten } : {}) };
  } catch (err: unknown) {
    const message = errMsg(err);
    if (err instanceof NotKeptError) {
      sendLog(`⚠️ Backup restore not started: ${message}`);
      return {
        ok: false,
        restored: [],
        error: 'not-kept',
        ...(err.reason instanceof BackupUnreadableError ? { unreadable: err.reason.files } : {}),
      };
    }
    if (err instanceof RestoreBusyError) return { ok: false, restored: [], error: 'busy' };
    sendLog(`⚠️ Backup restore failed: ${message}`);
    return { ok: false, restored: [], error: err instanceof BackupTooLargeError ? 'too-large' : message };
  } finally {
    await broadcastRestorePoints();
  }
}
