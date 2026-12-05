import type { OutputFile } from '../../../../shared/types';
import type {
  ConversationFolder,
  FolderActionError,
  FolderActionResult,
  FolderDeleteResult,
} from '../../../../shared/conversationFolders';
import { folderKey, systemFolderLabelKey } from '../../../../shared/conversationFolders';
import type { ConversationMoveResult } from '../../../../shared/conversationMove';
import { fillTemplate } from '../../../../shared/fillTemplate';
import type { AppNotice } from '../../hooks/useUiNotifications';
import type { SidebarRow } from '../../utils/timeGroups';

type Translate = (key: string) => string;

export function folderLabel(name: string, t: Translate): string {
  const key = systemFolderLabelKey(name);
  return key ? t(key) : name;
}

export function uniqueFolderName(base: string, existing: readonly string[]): string {
  const taken = new Set(existing.map(folderKey));
  if (!taken.has(folderKey(base))) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base} ${n}`;
    if (!taken.has(folderKey(candidate))) return candidate;
  }
}

export function folderErrorMessage(error: FolderActionError | undefined, t: Translate): string {
  switch (error) {
    case 'missing': return t('sidebar.folder.missing');
    case 'busy': return t('sidebar.folder.renameBusy');
    case 'failed':
    case undefined: return t('sidebar.folder.failed');
    default: return t(`sidebar.folder.invalid.${error}`);
  }
}

export function moveResultNotice(result: ConversationMoveResult, t: Translate): AppNotice | null {
  if (result.error) return { level: 'error', message: t('chat.move.failed') };
  const refused = result.outcomes.filter((outcome) => outcome.status !== 'moved' && outcome.status !== 'unchanged');
  if (refused.length === 0) return null;
  const busy = refused.filter((outcome) => outcome.status === 'busy');
  if (busy.length === refused.length) {
    const [first] = busy;
    if (busy.length === 1 && first?.status === 'busy') return { level: 'error', message: t(`chat.move.busy.${first.reason}`) };
    return { level: 'error', message: fillTemplate(t('chat.move.busyMany'), { count: busy.length }) };
  }
  if (refused.every((outcome) => outcome.status === 'missing')) return { level: 'error', message: t('chat.move.missing') };
  return { level: 'error', message: fillTemplate(t('chat.move.failedMany'), { count: refused.length }) };
}

export interface MoveMenuModel {
  targets: ConversationFolder[];
  canMoveOut: boolean;
}

export function moveMenuModel(files: readonly Pick<OutputFile, 'folder'>[], folders: readonly ConversationFolder[]): MoveMenuModel {
  const keys = new Set(files.map((file) => (file.folder ? folderKey(file.folder) : '')));
  const sharedFolder = keys.size === 1 ? [...keys][0] : null;
  return {
    targets: folders.filter((folder) => folderKey(folder.name) !== sharedFolder),
    canMoveOut: files.some((file) => Boolean(file.folder)),
  };
}

export function dropTargetForRow(row: SidebarRow | undefined): string | null {
  if (!row) return null;
  if (row.kind === 'folder') return row.folder.name;
  if (row.kind === 'section') return row.key === 'conversations' ? '' : null;
  if (row.kind === 'header') return '';
  if (row.kind === 'knowledge') return null;
  if (row.file.pinned && !row.inFolder) return null;
  return row.inFolder ?? '';
}

export function pathsToMove(dragged: readonly Pick<OutputFile, 'path' | 'folder'>[], target: string): string[] {
  const key = target ? folderKey(target) : '';
  return dragged.filter((file) => (file.folder ? folderKey(file.folder) : '') !== key).map((file) => file.path);
}

export interface FolderDeleteDeps {
  remove: (name: string) => Promise<FolderDeleteResult>;
  create: (name: string) => Promise<FolderActionResult>;
  restore: (trashIds: string[]) => Promise<string[]>;
  notify: (notice: AppNotice) => unknown;
  t: Translate;
}

export async function deleteFolderWithNotice(name: string, label: string, deps: FolderDeleteDeps): Promise<FolderDeleteResult | null> {
  const result = await deps.remove(name).catch((): null => null);
  if (!result || !result.ok) {
    deps.notify({ level: 'error', message: deps.t(result?.error === 'missing' ? 'sidebar.folder.missing' : 'sidebar.folder.failed') });
    return result;
  }
  const batch = [...result.trashIds];
  const notes: string[] = [];
  if (result.busy > 0) notes.push(fillTemplate(deps.t('sidebar.folder.deleteBusy'), { count: result.busy }));
  if (result.failed > 0) notes.push(fillTemplate(deps.t('sidebar.folder.deleteFailed'), { count: result.failed }));
  if (!result.removed && result.busy === 0 && result.failed === 0) notes.push(deps.t('sidebar.folder.keptOtherFiles'));
  const canUndo = batch.length > 0 || result.removed;
  deps.notify({
    level: notes.length > 0 ? 'warning' : 'success',
    title: fillTemplate(deps.t('sidebar.folder.deleted'), { name: label }),
    message: notes.length > 0 ? notes.join(' ') : deps.t('sidebar.folder.deletedDetail'),
    ...(canUndo ? {
      undo: {
        label: deps.t('trash.undo'),
        run: () => {
          void (async () => {
            if (batch.length === 0) {
              const made = await deps.create(name).catch((): null => null);
              if (!made?.ok) deps.notify({ level: 'error', message: folderErrorMessage(made?.error, deps.t) });
              return;
            }
            const restored = await deps.restore(batch).catch((): string[] => []);
            if (restored.length < batch.length) deps.notify({ level: 'error', message: deps.t('trash.restoreFailed') });
          })();
        },
      },
    } : {}),
  });
  return result;
}
