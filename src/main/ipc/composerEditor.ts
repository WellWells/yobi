import { app, ipcMain } from 'electron';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import * as path from 'node:path';
import { IPC } from '../../shared/types';
import type { ComposerEditorEventPayload, ExternalEditorSettings } from '../../shared/types';
import { config, saveConfig } from '../config';
import { getMainWindow, sendLog, sendToRenderer } from '../helpers';
import { EDITOR_CODE_FILE_NAME, EDITOR_FILE_NAME, openEditorSession, type EditorSession } from '../externalEditor';
import { editorChoiceFor, editorSettingsSnapshot, normalizeEditorChoice } from '../editorPresets';

const sessions = new Map<string, EditorSession>();

function returnToComposer(): void {
  const win = getMainWindow();
  if (!win || win.isMinimized() || win.isFocused()) return;
  if (process.platform === 'darwin') app.focus({ steal: true });
  win.focus();
}

export function applyEditorSettings(update: unknown): ExternalEditorSettings {
  const next = update && typeof update === 'object' ? update as { choice?: unknown; command?: unknown } : {};
  config.externalEditor = normalizeEditorChoice(next.choice);
  if (typeof next.command === 'string') config.externalEditorCommand = next.command.trim();
  saveConfig({ externalEditor: config.externalEditor, externalEditorCommand: config.externalEditorCommand });
  return editorSettingsSnapshot(config.externalEditor, config.externalEditorCommand);
}

export function registerComposerEditorHandlers(): void {
  ipcMain.handle(IPC.COMPOSER_EDITOR_OPEN, async (_event, text: unknown, kind: unknown): Promise<string | null> => {
    if (typeof text !== 'string') return null;
    const id = randomUUID();
    const choice = editorChoiceFor(config.externalEditor, config.externalEditorCommand);
    if (config.externalEditor && config.externalEditor !== 'custom' && choice.kind === 'auto') {
      sendLog(`⚠️ External editor "${config.externalEditor}" not found — using the automatic choice`);
    }
    try {
      const session = await openEditorSession(text, (event) => {
        if (event.kind !== 'saved') sessions.delete(id);
        if (event.kind === 'failed') sendLog(`⚠️ External editor failed: ${event.detail}`);
        if (event.kind === 'closed') returnToComposer();
        const payload: ComposerEditorEventPayload = { id, ...event };
        sendToRenderer(IPC.COMPOSER_EDITOR_EVENT, payload);
      }, { choice, fileName: kind === 'code' ? EDITOR_CODE_FILE_NAME : EDITOR_FILE_NAME });
      if (!session.isOpen()) return null;
      sessions.set(id, session);
      return id;
    } catch (err: unknown) {
      sendLog(`⚠️ External editor failed: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  });

  ipcMain.handle(IPC.COMPOSER_EDITOR_FINISH, async (_event, id: unknown): Promise<string | null> => {
    if (typeof id !== 'string') return null;
    const text = await sessions.get(id)?.finish() ?? null;
    sessions.delete(id);
    return text;
  });

  ipcMain.handle(IPC.COMPOSER_EDITOR_SETTINGS_GET, (): ExternalEditorSettings =>
    editorSettingsSnapshot(config.externalEditor, config.externalEditorCommand));

  ipcMain.handle(IPC.COMPOSER_EDITOR_SETTINGS_SET, (_event, update: unknown): ExternalEditorSettings => applyEditorSettings(update));

  app.on('will-quit', () => {
    for (const session of sessions.values()) rmSync(path.dirname(session.file), { recursive: true, force: true });
    sessions.clear();
  });
}
