import React, { useState } from 'react';
import { Box, Group, Stack, Button as MButton } from '@mantine/core';
import { SearchSection } from '../FreezeWhileHidden';
import { Download, FolderOpen, RotateCcw, ShieldExclamationPoint, Trash, Upload } from 'lucide-react';
import { AtComputer, SectionCard, GroupHeader, SectionTitle, SettingAction, SettingRow, SettingDivider } from '../components';
import { WebDialog } from '../../../components/WebDialog';
import { BackupExportModal } from '../backup/BackupExportModal';
import { BackupImportModal } from '../backup/BackupImportModal';
import { RestorePointRows } from '../backup/RestorePointRows';
import type { BackupImportResult } from '../../../../../shared/types';
import { TAG_SETS } from '../hooks/useSettingsNav';
import { computerPlatform } from '../../../utils/computerPlatform';

export type DangerAction = 'reset' | 'clear-history' | null;

interface Props {
  dangerAction: DangerAction;
  setDangerAction: (action: DangerAction) => void;
  onConfirmDangerAction: () => Promise<void>;
  onOpenConfigDir: () => Promise<void>;
  onBackupRestored: (result: BackupImportResult) => Promise<void> | void;
  t: (key: string) => string;
  showSection: (tags: readonly string[], category: 'system') => boolean;
  isSearching: boolean;
  sectionGap: number;
}

export const SystemSection: React.FC<Props> = ({
  dangerAction, setDangerAction, onConfirmDangerAction,
  onOpenConfigDir, onBackupRestored,
  t, showSection, isSearching, sectionGap,
}) => {
  const isMac = computerPlatform === 'darwin';
  const revealLabel = isMac ? t('settings.config.reveal.mac') : t('settings.config.reveal.win');

  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  return (
    <Box>
      <SearchSection shown={showSection(TAG_SETS.config, 'system')}>
        {}
        <SectionCard style={{ marginBottom: sectionGap }}>
          <Stack gap={12}>
            <SettingRow
              label={t('settings.config.openDir')}
              hint={t('settings.config.openDirHint')} control={
                <AtComputer as="word">
                  <MButton
                    variant="default"
                    leftSection={<FolderOpen size={13} />}
                    onClick={() => { void onOpenConfigDir(); }}
                  >
                    {revealLabel}
                  </MButton>
                </AtComputer>
              }
            />
            <SettingRow
              label={t('settings.config.backupRestore')}
              hint={t('settings.backup.row.hint')}
              control={
                <AtComputer as="word">
                  <Group gap={8} wrap="nowrap">
                    <MButton
                      variant="default"
                      leftSection={<Upload size={13} />}
                      onClick={() => setExportOpen(true)}
                    >
                      {t('settings.backup.export')}
                    </MButton>
                    <MButton
                      variant="default"
                      leftSection={<Download size={13} />}
                      onClick={() => setImportOpen(true)}
                    >
                      {t('settings.backup.restore')}
                    </MButton>
                  </Group>
                </AtComputer>
              }
            />
            <RestorePointRows t={t} onRestored={onBackupRestored} />
          </Stack>
        </SectionCard>
      </SearchSection>

      {isSearching && showSection(TAG_SETS.danger, 'system') && <GroupHeader label={t('settings.group.danger')} />}

      <SearchSection shown={showSection(TAG_SETS.danger, 'system')}>
        <SectionCard danger style={{ marginBottom: 24 }}>
          <SectionTitle icon={<ShieldExclamationPoint size={15} />} label={t('settings.danger.title')} c="var(--error-text)" />
          <Stack gap={12}>
            <SettingAction
              label={t('settings.danger.clearHistory')}
              hint={t('settings.danger.clearHistoryHint')}
              button={t('common.delete')}
              icon={<Trash size={13} />}
              onClick={() => setDangerAction('clear-history')}
            />
            <SettingDivider danger />
            <SettingRow
              label={t('settings.reset')}
              hint={t('settings.reset.hint')} control={
                <AtComputer as="word">
                  <MButton
                    data-danger
                    variant="filled"
                    color="red"
                    leftSection={<RotateCcw size={13} />}
                    style={{ flexShrink: 0 }}
                    miw={96}
                    onClick={() => setDangerAction('reset')}
                  >
                    {t('settings.reset.button')}
                  </MButton>
                </AtComputer>
              }
            />
          </Stack>
        </SectionCard>
      </SearchSection>

      <BackupExportModal open={exportOpen} t={t} onClose={() => setExportOpen(false)} />
      <BackupImportModal
        open={importOpen}
        t={t}
        onClose={() => setImportOpen(false)}
        onImported={onBackupRestored}
      />

      <WebDialog
        open={dangerAction !== null}
        title={
          dangerAction === 'clear-history'
            ? t('settings.danger.clearHistoryTitle')
            : t('settings.danger.resetTitle')
        }
        description={
          dangerAction === 'clear-history'
            ? t('settings.danger.clearHistoryDetail')
            : t('settings.danger.resetDetail')
        }
        confirmText={
          dangerAction === 'clear-history'
            ? t('dialog.deleteAll')
            : t('settings.reset.button')
        }
        cancelText={t('dialog.cancel')}
        danger={dangerAction === 'clear-history' || dangerAction === 'reset'}
        onConfirm={onConfirmDangerAction}
        onCancel={() => setDangerAction(null)}
      />
    </Box>
  );
};
