import React from 'react';
import { Box, Group, Text } from '@mantine/core';
import { Folder, FolderOpen } from 'lucide-react';
import type { ConversationFolder } from '../../../../shared/conversationFolders';
import type { AiNameSource } from '../../../../shared/aiName';
import { RenameInput } from '../RenameInput';
import { RowMoreButton } from '../RowMoreButton';
import type { MenuAnchor } from '../RowMoreButton';
import { folderRowKey } from '../../utils/sidebarOrder';
import { SIDEBAR_ICON } from '../PanelToolbar';
import styles from '../Sidebar.module.css';

interface FolderRowProps<F extends { name: string }> {
  folder: F;
  label: string;
  count: number;
  expanded: boolean;
  isRenaming: boolean;
  renameText: string;
  setRenameText: (text: string) => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
  aiSource: AiNameSource | null;
  menuOpen: boolean;
  moreLabel: string;
  dropTarget: boolean;
  status?: React.ReactNode;
  onToggle: (folder: F) => void;
  onOpenMenu: (e: React.MouseEvent<HTMLElement>, folder: F) => void;
  onOpenMenuAt: (folder: F, at: MenuAnchor) => void;
  registerItemRef?: (key: string, node: HTMLDivElement | null) => void;
  tabbable: boolean;
}

function FolderRowView<F extends { name: string } = ConversationFolder>({
  folder, label, count, expanded, isRenaming, renameText, setRenameText, onCommitRename, onCancelRename, aiSource,
  menuOpen, moreLabel, dropTarget, status, onToggle, onOpenMenu, onOpenMenuAt, registerItemRef, tabbable,
}: FolderRowProps<F>): React.ReactElement {
  return (
    <Box
      ref={(node: HTMLDivElement | null) => registerItemRef?.(folderRowKey(folder.name), node)}
      role="treeitem"
      aria-level={2}
      tabIndex={tabbable ? 0 : -1}
      aria-expanded={expanded}
      className={styles.folderItem}
      data-menu-open={menuOpen || undefined}
      data-drop-target={dropTarget || undefined}
      data-editing={String(isRenaming)}
      onClick={() => { if (!isRenaming) onToggle(folder); }}
      onContextMenu={(e) => onOpenMenu(e, folder)}
    >
      <Group gap={8} wrap="nowrap">
        {expanded
          ? <FolderOpen size={SIDEBAR_ICON} color="var(--text-muted)" style={{ flexShrink: 0 }} />
          : <Folder size={SIDEBAR_ICON} color="var(--text-muted)" style={{ flexShrink: 0 }} />}
        {isRenaming ? (
          <RenameInput
            autoFocus
            value={renameText}
            onChange={setRenameText}
            ai={aiSource}
            onClick={(e) => e.stopPropagation()}
            onFocus={(e) => e.currentTarget.select()}
            commitOnBlur
            onCommit={onCommitRename}
            onCancel={onCancelRename}
            tone="accent"
            size="xs"
            style={{ flex: 1, minWidth: 0 }}
          />
        ) : (
          <Text fz="var(--font-size-base)" lh={1.4} flex={1} truncate title={label}>{label}</Text>
        )}
        {!isRenaming && status}
        {!isRenaming && (
          <Text component="span" fz="var(--font-size-xs)" className={`${styles.timestamp} ${styles.folderCount}`}>{count}</Text>
        )}
      </Group>
      {!isRenaming && (
        <RowMoreButton
          label={moreLabel}
          menuOpen={menuOpen}
          onOpen={(at) => onOpenMenuAt(folder, at)}
          className={styles.folderMore}
          pointerOnly
        />
      )}
    </Box>
  );
}

export const FolderRow = React.memo(FolderRowView) as typeof FolderRowView;
