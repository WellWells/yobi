import React from 'react';
import { ActionIcon, Tooltip } from '@mantine/core';
import { Menu as MMenu } from '../AppMenu';
import { Folder, FolderInput, FolderOpen, FolderOutput, FolderPlus, Pencil, RefreshCw, Trash } from 'lucide-react';
import type { ConversationFolder } from '../../../../shared/conversationFolders';
import type { OutputFile } from '../../../../shared/types';
import { useResolvedCombo } from '../../store/shortcutStore';
import { isMac } from '../../utils/keyLabels';
import type { SidebarKnowledgeBase } from '../../utils/timeGroups';
import { isWebClient } from '../../utils/webClient';
import type { KnowledgeMenuState } from './useSidebarKnowledge';
import { ContextMenuPortal, useLastOpened } from '../ContextMenuPortal';
import type { MenuAnchor } from '../ContextMenuPortal';
import { DangerMenuItem } from '../DangerMenuItem';
import { ShortcutHint } from '../ShortcutHint';
import { folderLabel, moveMenuModel } from './folderActions';

type Translate = (key: string) => string;

const SUB_POSITION = 'right-start' as const;

export interface FolderMenuState extends MenuAnchor {
  folder: ConversationFolder;
}

interface MoveToFolderItemsProps {
  files: readonly Pick<OutputFile, 'folder'>[];
  folders: readonly ConversationFolder[];
  onMove: (folder: string) => void;
  onMoveToNew: () => void;
  t: Translate;
  label?: (name: string) => string;
}

export const MoveToFolderItems: React.FC<MoveToFolderItemsProps> = ({ files, folders, onMove, onMoveToNew, t, label }) => {
  const { targets, canMoveOut } = moveMenuModel(files, folders);
  return (
    <>
      {targets.map((folder) => (
        <MMenu.Item key={folder.name} leftSection={<Folder size={13} />} onClick={() => onMove(folder.name)}>
          {label ? label(folder.name) : folderLabel(folder.name, t)}
        </MMenu.Item>
      ))}
      {canMoveOut && (
        <MMenu.Item leftSection={<FolderOutput size={13} />} onClick={() => onMove('')}>
          {t('context.moveOutOfFolder')}
        </MMenu.Item>
      )}
      {(targets.length > 0 || canMoveOut) && <MMenu.Divider />}
      <MMenu.Item leftSection={<FolderPlus size={13} />} onClick={onMoveToNew}>
        {t('context.newFolderEllipsis')}
      </MMenu.Item>
    </>
  );
};

interface MoveToFolderSubProps extends MoveToFolderItemsProps {
  disabled?: boolean;
}

export const MoveToFolderSub: React.FC<MoveToFolderSubProps> = ({ disabled, ...items }) => (
  <MMenu.Sub position={SUB_POSITION}>
    <MMenu.Sub.Target>
      <MMenu.Sub.Item leftSection={<FolderInput size={13} />} disabled={disabled}>
        {items.t('context.moveToFolder')}
      </MMenu.Sub.Item>
    </MMenu.Sub.Target>
    <MMenu.Sub.Dropdown>
      <MoveToFolderItems {...items} />
    </MMenu.Sub.Dropdown>
  </MMenu.Sub>
);

export const MoveToFolderButton: React.FC<MoveToFolderSubProps> = ({ disabled, ...items }) => (
  <MMenu position="top-start" withinPortal>
    <MMenu.Target>
      <Tooltip label={items.t('context.moveToFolder')} position="top">
        <ActionIcon size="input-xs" variant="default" aria-label={items.t('context.moveToFolder')} disabled={disabled}>
          <FolderInput size={14} />
        </ActionIcon>
      </Tooltip>
    </MMenu.Target>
    <MMenu.Dropdown>
      <MoveToFolderItems {...items} />
    </MMenu.Dropdown>
  </MMenu>
);

interface FolderContextMenuProps {
  menu: FolderMenuState | null;
  onClose: () => void;
  onRename: (folder: ConversationFolder) => void;
  onDelete: (folder: ConversationFolder) => void;
  t: Translate;
}

export const FolderContextMenu: React.FC<FolderContextMenuProps> = ({ menu, onClose, onRename, onDelete, t }) => {
  const editTitleCombo = useResolvedCombo('files.editTitle');
  const deleteCombo = useResolvedCombo('files.delete');
  const last = useLastOpened(menu);
  if (!last) return null;
  const { folder } = last;
  return (
    <ContextMenuPortal position={menu} onClose={onClose} title={folderLabel(folder.name, t)}>
      {!folder.system && (
        <MMenu.Item
          leftSection={<Pencil size={13} />}
          rightSection={<ShortcutHint combo={editTitleCombo} />}
          onClick={() => { onClose(); onRename(folder); }}
        >
          {t('sidebar.folder.rename')}
        </MMenu.Item>
      )}
      <DangerMenuItem
        leftSection={<Trash size={13} />}
        rightSection={<ShortcutHint combo={deleteCombo} />}
        onClick={() => { onClose(); onDelete(folder); }}
      >
        {t('sidebar.folder.delete')}
      </DangerMenuItem>
    </ContextMenuPortal>
  );
};

interface KnowledgeContextMenuProps {
  menu: KnowledgeMenuState | null;
  onClose: () => void;
  onRename: (base: SidebarKnowledgeBase) => void;
  onSync: (base: SidebarKnowledgeBase) => void;
  onOpenFolder: (base: SidebarKnowledgeBase) => void;
  onRemove: (base: SidebarKnowledgeBase) => void;
  t: Translate;
}

export const KnowledgeContextMenu: React.FC<KnowledgeContextMenuProps> = ({
  menu, onClose, onRename, onSync, onOpenFolder, onRemove, t,
}) => {
  const last = useLastOpened(menu);
  if (!last) return null;
  const { base } = last;
  const here = !isWebClient();
  const run = (action: (target: SidebarKnowledgeBase) => void) => () => { onClose(); action(base); };
  return (
    <ContextMenuPortal position={menu} onClose={onClose} title={base.name}>
      {here && <MMenu.Item leftSection={<Pencil size={13} />} onClick={run(onRename)}>{t('sidebar.knowledge.rename')}</MMenu.Item>}
      <MMenu.Item leftSection={<RefreshCw size={13} />} onClick={run(onSync)}>{t('settings.knowledge.sync')}</MMenu.Item>
      {here && (
        <>
          <MMenu.Item leftSection={<FolderOpen size={13} />} onClick={run(onOpenFolder)}>
            {t(isMac ? 'context.showInFolder.mac' : 'context.showInFolder')}
          </MMenu.Item>
          <MMenu.Divider />
          <DangerMenuItem leftSection={<Trash size={13} />} onClick={run(onRemove)}>{t('settings.knowledge.remove')}</DangerMenuItem>
        </>
      )}
    </ContextMenuPortal>
  );
};
