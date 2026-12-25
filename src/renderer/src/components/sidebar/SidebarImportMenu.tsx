import React, { useState } from 'react';
import { Stack, Text } from '@mantine/core';
import { Menu as MMenu } from '../AppMenu';
import { useFileDialog } from '@mantine/hooks';
import { ChevronDown, Download, Ellipsis } from 'lucide-react';
import { NotionIcon } from '../../config/brandIcons';
import { ToolbarIconButton, useToolbarButtonLook } from '../PanelToolbar';
import { NotionImportDialog } from './NotionImportDialog';
import { IMPORT_ACCEPT } from './useConversationImport';

interface SidebarImportMenuProps {
  onPickFiles: (files: File[]) => void;
  onOpenImported: (path: string) => void;
  t: (key: string) => string;
}

export const SidebarImportMenu: React.FC<SidebarImportMenuProps> = ({ onPickFiles, onOpenImported, t }) => {
  const { round } = useToolbarButtonLook();
  const [notionOpen, setNotionOpen] = useState(false);
  const filePicker = useFileDialog({
    multiple: true,
    accept: IMPORT_ACCEPT,
    onChange: (files) => { if (files?.length) onPickFiles(Array.from(files)); },
  });
  return (
    <>
      <MMenu position="bottom-end" offset={4} withinPortal shadow="md" width={280}>
        <MMenu.Target>
          <ToolbarIconButton icon={round ? Ellipsis : ChevronDown} label={t('chat.new.more')} onClick={() => undefined} />
        </MMenu.Target>
        <MMenu.Dropdown>
          <MMenu.Item leftSection={<Download size={14} />} onClick={filePicker.open}>
            {t('sidebar.import.local')}
          </MMenu.Item>
          <MMenu.Item leftSection={<NotionIcon size={14} />} onClick={() => setNotionOpen(true)}>
            <Stack gap={2}>
              <Text fz="inherit">{t('sidebar.import.notion')}</Text>
              <Text fz="var(--font-size-xs)" c="var(--text-muted)" lh={1.4}>{t('sidebar.import.notionHint')}</Text>
            </Stack>
          </MMenu.Item>
        </MMenu.Dropdown>
      </MMenu>
      <NotionImportDialog open={notionOpen} onClose={() => setNotionOpen(false)} onImported={onOpenImported} t={t} />
    </>
  );
};
