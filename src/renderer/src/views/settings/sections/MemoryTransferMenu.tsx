import React, { useState } from 'react';
import { ActionIcon, Loader } from '@mantine/core';
import { Menu } from '../../../components/AppMenu';
import { Copy, Download, EllipsisVertical, Upload } from 'lucide-react';
import { AtComputer } from '../../../components/AtComputer';
import { TooltipTarget } from '../../../components/TooltipTarget';
import { Z_POPOVER } from '../../../config/zLayers';
import { userMemoryApi } from '../../../api/electronApi';
import { copyToClipboard } from '../../../hooks/useCopyFeedback';
import { showAppNotice } from '../../../hooks/useUiNotifications';
import { memoryExportText } from '../../../../../shared/memoryTransfer';
import type { UserMemoryEntry } from '../../../../../shared/userMemory';
import type { MemoryImported } from './MemoryCurateModal';

interface Props {
  entries: readonly UserMemoryEntry[];
  onImported: (imported: MemoryImported) => void;
  t: (key: string) => string;
}

export const MemoryTransferMenu: React.FC<Props> = ({ entries, onImported, t }) => {
  const [busy, setBusy] = useState(false);
  const empty = entries.length === 0;

  const copyAll = async (): Promise<void> => {
    if (await copyToClipboard(memoryExportText(entries))) {
      showAppNotice({ message: t('settings.memory.copied') });
    }
  };

  const exportFile = async (): Promise<void> => {
    setBusy(true);
    try {
      const result = await userMemoryApi.exportFile();
      if (result.status === 'saved') showAppNotice({ message: t('settings.memory.export.saved'), filePath: result.filePath });
      if (result.status === 'failed') showAppNotice({ title: t('settings.memory.export.failed'), message: result.error, level: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const importFile = async (): Promise<void> => {
    setBusy(true);
    try {
      const result = await userMemoryApi.importFile();
      if (result.ok) {
        onImported({ proposal: result.proposal, duplicates: result.duplicates });
        return;
      }
      if (result.reason === 'cancelled') return;
      showAppNotice({
        title: t('settings.memory.import.failed'),
        message: result.reason === 'failed' ? result.error : t(`settings.memory.import.${result.reason}`),
        level: result.reason === 'failed' ? 'error' : 'warning',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Menu position="bottom-end" withinPortal zIndex={Z_POPOVER}>
      <Menu.Target>
        <TooltipTarget label={t('common.moreActions')} position="bottom">
          <ActionIcon variant="subtle" size={30} aria-label={t('common.moreActions')} disabled={busy}>
            {busy ? <Loader size={14} /> : <EllipsisVertical size={15} />}
          </ActionIcon>
        </TooltipTarget>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item leftSection={<Copy size={14} />} disabled={empty} onClick={() => { void copyAll(); }}>
          {t('settings.memory.copyAll')}
        </Menu.Item>
        <Menu.Item leftSection={<Upload size={14} />} disabled={empty} onClick={() => { void exportFile(); }}>
          {t('settings.memory.export')}
        </Menu.Item>
        <AtComputer as="nothing">
          <Menu.Item leftSection={<Download size={14} />} onClick={() => { void importFile(); }}>
            {t('settings.memory.import')}
          </Menu.Item>
        </AtComputer>
      </Menu.Dropdown>
    </Menu>
  );
};
