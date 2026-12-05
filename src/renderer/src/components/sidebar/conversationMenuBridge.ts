import { useEffect, useRef } from 'react';
import type { BatchCaptureFormat, OutputFile } from '../../../../shared/types';
import type {
  ConversationMenuCommandEvent, ConversationMenuFolder, ConversationMenuTarget,
} from '../../../../shared/conversationMenu';
import type { ConversationFolder } from '../../../../shared/conversationFolders';
import { conversationMoveKey } from '../../../../shared/conversationMove';
import { conversationMenuApi, fileApi } from '../../api/electronApi';
import { useAppStore } from '../../store/appStore';
import { useFolderStore } from '../../store/folderStore';
import { useI18nStore } from '../../store/i18nStore';
import { exportConversationMarkdown } from '../../utils/conversationMarkdownExport';
import { folderLabel } from './folderActions';
import { isMac } from '../../utils/keyLabels';

export interface ConversationMenuHandlers {
  onNew: () => void;
  onTogglePin: (file: OutputFile) => void;
  onEditTitle: (file: OutputFile) => void;
  onReveal: (file: OutputFile) => void;
  onExportCards: (format: BatchCaptureFormat, file: OutputFile) => void;
  onExportMarkdown: (file: OutputFile) => void;
  onMoveToFolder: (file: OutputFile, folder: string) => void;
  onMoveToNewFolder: (file: OutputFile) => void;
  onDelete: (file: OutputFile) => void;
}

export function menuTargetFor(
  selected: OutputFile | null,
  files: readonly OutputFile[],
  folders: readonly ConversationMenuFolder[] = [],
): ConversationMenuTarget | null {
  if (!selected?.path) return null;
  const key = conversationMoveKey(selected.path);
  const listed = files.find((file) => conversationMoveKey(file.path) === key) ?? selected;
  return { path: selected.path, pinned: Boolean(listed.pinned), folder: listed.folder ?? null, folders: [...folders] };
}

export function showRowOf(file: OutputFile): void {
  if (file.folder) useFolderStore.getState().setOpen(file.folder, true);
}

export function menuFoldersFor(folders: readonly ConversationFolder[], t: (key: string) => string): ConversationMenuFolder[] {
  return folders.map((folder) => ({ name: folder.name, label: folderLabel(folder.name, t) }));
}

export function runConversationMenuCommand(
  event: ConversationMenuCommandEvent,
  files: readonly OutputFile[],
  handlers: ConversationMenuHandlers,
): boolean {
  if (event.command === 'new') {
    handlers.onNew();
    return true;
  }
  if (!event.path) return false;
  const key = conversationMoveKey(event.path);
  const file = files.find((entry) => conversationMoveKey(entry.path) === key);
  if (!file) return false;
  switch (event.command) {
    case 'togglePin': handlers.onTogglePin(file); break;
    case 'editTitle': handlers.onEditTitle(file); break;
    case 'reveal': handlers.onReveal(file); break;
    case 'exportPdf': handlers.onExportCards('pdf', file); break;
    case 'exportPng': handlers.onExportCards('png', file); break;
    case 'exportMarkdown': handlers.onExportMarkdown(file); break;
    case 'moveToFolder':
      if (typeof event.folder !== 'string') return false;
      handlers.onMoveToFolder(file, event.folder);
      break;
    case 'moveToNewFolder': handlers.onMoveToNewFolder(file); break;
    case 'delete': handlers.onDelete(file); break;
  }
  return true;
}

interface ConversationMenuBridgeDeps {
  selectedFile: OutputFile | null;
  files: readonly OutputFile[];
  onNewConversation: () => void;
  onTogglePin: (file: OutputFile) => void;
  onEditTitle: (file: OutputFile) => void | Promise<void>;
  onExportCards: (format: BatchCaptureFormat, file: OutputFile) => void;
  onDelete: (file: OutputFile) => void;
  folders: readonly ConversationFolder[];
  onMoveToFolder: (paths: readonly string[], folder: string) => void | Promise<void>;
  onMoveToNewFolder: (paths: readonly string[]) => void | Promise<void>;
}

export function useConversationMenuBridge(deps: ConversationMenuBridgeDeps): void {
  const t = useI18nStore((s) => s.t);
  const target = menuTargetFor(deps.selectedFile, deps.files, menuFoldersFor(deps.folders, t));
  const report = JSON.stringify(target);
  const latest = useRef(deps);
  latest.current = deps;

  useEffect(() => {
    if (!isMac) return;
    void conversationMenuApi.setTarget(JSON.parse(report) as ConversationMenuTarget | null).catch(() => false);
  }, [report]);

  useEffect(() => {
    if (!isMac) return undefined;
    return conversationMenuApi.onCommand((event) => {
      const current = latest.current;
      const showChat = (): void => useAppStore.getState().setView('chat');
      runConversationMenuCommand(event, current.files, {
        onNew: () => { showChat(); current.onNewConversation(); },
        onTogglePin: current.onTogglePin,
        onEditTitle: (file) => { showChat(); showRowOf(file); void current.onEditTitle(file); },
        onReveal: (file) => { void fileApi.showInFolder(file.path); },
        onExportCards: (format, file) => { useAppStore.getState().closeSettings(); current.onExportCards(format, file); },
        onExportMarkdown: (file) => { void exportConversationMarkdown(file.path, useI18nStore.getState().t); },
        onMoveToFolder: (file, folder) => { void current.onMoveToFolder([file.path], folder); },
        onMoveToNewFolder: (file) => { showChat(); void current.onMoveToNewFolder([file.path]); },
        onDelete: current.onDelete,
      });
    });
  }, []);
}
