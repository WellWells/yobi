import { app, ipcMain } from 'electron';
import * as path from 'node:path';
import { IPC, isBotPlatform } from '../../shared/types';
import { toIsoDate } from '../../shared/localTime';
import { memoryExportText } from '../../shared/memoryTransfer';
import type { MemoryExportFileResult } from '../../shared/memoryTransfer';
import { normalizeMemoryNotes } from '../../shared/userMemory';
import type { BotSelfChange, MemoryEditFailure, MemoryEditResult, UserMemorySnapshot } from '../../shared/userMemory';
import { writeFileAtomic } from '../atomicWrite';
import { endWithdrawnBotWork } from '../botPermissions';
import { buildSafeFileNameFromTitle } from '../files';
import { getMainWindow, sendLog, sendToRenderer } from '../helpers';
import { getLangCache, localizeUserFacingError, t } from '../i18n';
import { showSaveDialogForWin } from './context';
import {
  addMemoryEntry,
  editMemoryEntry,
  loadUserMemory,
  memorySnapshot,
  onUserMemoryChanged,
  removeMemoryEntry,
  setBotSelfMark,
  undoMemoryNote,
  updateUserMemory,
} from '../memory';
import type { MemoryStateOutcome, UserMemoryState } from '../memory';

async function edit(apply: (state: UserMemoryState) => MemoryStateOutcome): Promise<MemoryEditResult> {
  const refused: { reason: MemoryEditFailure | null } = { reason: null };
  const { state } = await updateUserMemory((current) => {
    const outcome = apply(current);
    if (!outcome.ok) {
      refused.reason = outcome.reason;
      return null;
    }
    return { state: outcome.state, result: true };
  });
  const snapshot = memorySnapshot(state);
  return refused.reason ? { ok: false, reason: refused.reason, snapshot } : { ok: true, snapshot };
}

function editShown(rawId: unknown, shown: unknown, apply: (state: UserMemoryState, id: string) => MemoryStateOutcome): Promise<MemoryEditResult> {
  const id = String(rawId ?? '');
  return edit((state) => {
    const current = state.entries.find((entry) => entry.id === id);
    return current && current.text !== shown ? { ok: false, reason: 'changed' } : apply(state, id);
  });
}

async function exportToFile(): Promise<MemoryExportFileResult> {
  const { entries } = await loadUserMemory();
  if (entries.length === 0) return { status: 'empty' };
  const stem = buildSafeFileNameFromTitle(`${t(getLangCache(), 'settings.memory.title')} ${toIsoDate(new Date())}`);
  try {
    const picked = await showSaveDialogForWin(getMainWindow(), {
      defaultPath: path.join(app.getPath('documents'), `${stem}.md`),
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    });
    if (picked.canceled || !picked.filePath) return { status: 'cancelled' };
    await writeFileAtomic(picked.filePath, memoryExportText(entries));
    sendLog(`🧠 [Memory] exported ${entries.length} entries to a file`);
    return { status: 'saved', filePath: picked.filePath };
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : String(err);
    sendLog(`⚠️ [Memory] export failed: ${error}`);
    return { status: 'failed', error: localizeUserFacingError(error, getLangCache()) };
  }
}

export async function applyMemoryEnabled(enabled: unknown): Promise<UserMemorySnapshot> {
  const { state } = await updateUserMemory((current) => ({ state: { ...current, enabled: enabled === true }, result: true }));
  sendLog(`🧠 [Memory] ${state.enabled ? 'enabled' : 'disabled'}`);
  return memorySnapshot(state);
}

export function registerMemoryHandlers(onBotSelfChanged?: () => void): void {
  onUserMemoryChanged((state) => sendToRenderer(IPC.MEMORY_CHANGED, memorySnapshot(state)));

  ipcMain.handle(IPC.MEMORY_GET, async (): Promise<UserMemorySnapshot> => memorySnapshot(await loadUserMemory()));

  ipcMain.handle(IPC.MEMORY_SET_ENABLED, (_event, enabled: boolean): Promise<UserMemorySnapshot> => applyMemoryEnabled(enabled));

  ipcMain.handle(IPC.MEMORY_ADD, (_event, text: string) => edit((state) => addMemoryEntry(
    state,
    String(text ?? ''),
    { source: 'manual', now: new Date().toISOString() },
  )));

  ipcMain.handle(IPC.MEMORY_UPDATE, (_event, rawId: string, text: string, shown: string) => editShown(rawId, shown, (state, id) => editMemoryEntry(
    state,
    id,
    String(text ?? ''),
    { now: new Date().toISOString(), byUser: true },
  )));

  ipcMain.handle(IPC.MEMORY_DELETE, (_event, rawId: string, shown: string) => editShown(rawId, shown, removeMemoryEntry));

  ipcMain.handle(IPC.MEMORY_CLEAR, async (): Promise<UserMemorySnapshot> => {
    const { state } = await updateUserMemory((current) => (
      current.entries.length === 0 ? null : { state: { ...current, entries: [] }, result: true }
    ));
    return memorySnapshot(state);
  });

  ipcMain.handle(IPC.MEMORY_EXPORT_FILE, (): Promise<MemoryExportFileResult> => exportToFile());

  ipcMain.handle(IPC.MEMORY_UNDO,async (_event, rawNote: unknown): Promise<{ ok: boolean; snapshot: UserMemorySnapshot }> => {
    const [note] = normalizeMemoryNotes([rawNote]);
    const { state, result } = await updateUserMemory((current) => {
      const next = note ? undoMemoryNote(current, note, new Date().toISOString()) : null;
      return next ? { state: next, result: true } : null;
    });
    return { ok: result === true, snapshot: memorySnapshot(state) };
  });

  ipcMain.handle(IPC.MEMORY_SET_BOT_SELF, async (_event, raw: Partial<BotSelfChange>): Promise<UserMemorySnapshot> => {
    const platform = typeof raw?.platform === 'string' && isBotPlatform(raw.platform) ? raw.platform : null;
    const userId = String(raw?.userId ?? '').trim();
    if (!platform || !userId || typeof raw?.self !== 'boolean') return memorySnapshot(await loadUserMemory());
    const { state, changed } = await setBotSelfMark(platform, userId, raw.self);
    if (changed) {
      onBotSelfChanged?.();
      void endWithdrawnBotWork(platform);
    }
    return memorySnapshot(state);
  });
}
