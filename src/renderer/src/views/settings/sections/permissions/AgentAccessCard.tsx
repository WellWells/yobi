import React, { useState } from 'react';
import { Group, Stack, Text } from '@mantine/core';
import { Folder } from 'lucide-react';
import { READ_MODES } from '../../../../../../shared/agentAccess';
import type { AccessRequest, AgentAccessView, FolderList, ReadMode } from '../../../../../../shared/agentAccess';
import { AppButton } from '../../../../components/AppButton';
import { WebDialog } from '../../../../components/WebDialog';
import { AtComputer, FitSelectDropdown, SectionCard, SectionTitle, SettingDivider, SettingRow, StatusLine } from '../../components';

interface Props {
  t: (key: string) => string;
  view: AgentAccessView;
  busy: boolean;
  run: (request: AccessRequest) => Promise<void>;
  sectionGap: number;
}

export const AgentAccessCard: React.FC<Props> = ({ t, view, busy, run, sectionGap }) => {
  const [protectedOpen, showProtected] = useState(false);
  const [remove, setRemove] = useState<string>();
  const { settings, workspace, check } = view;
  const pathText = (value: string) => <Text span inherit style={{ overflowWrap: 'anywhere' }}>{value}</Text>;
  const folders = (list: FolderList) => (
    <>
      <SettingRow label={list === 'blocked' ? t('settings.agentFiles.blocked') : t('settings.agentFiles.allowed')}
        hint={list === 'blocked' ? t('settings.agentFiles.blockedHint') : t('settings.agentFiles.allowedHint')}
        control={<AtComputer as="word"><AppButton size="xs" variant="default" disabled={busy} onClick={() => void run({ action: 'add', list })}>
          {list === 'blocked' ? t('settings.agentFiles.addBlocked') : t('settings.agentFiles.addAllowed')}
        </AppButton></AtComputer>} />
      {settings[list].map((path) => (
        <SettingRow key={path} sub label={pathText(path)} control={
          <AppButton size="xs" variant="subtle" disabled={busy}
            onClick={() => list === 'blocked' ? setRemove(path) : void run({ action: 'remove', list, path })}>
            {t('settings.agentFiles.remove')}
          </AppButton>
        } />
      ))}
    </>
  );
  return (
    <SectionCard style={{ marginBottom: sectionGap }}>
      <SectionTitle icon={<Folder size={15} />} label={t('settings.agentFiles.title')} />
      <Stack gap={12}>
        <SettingRow label={t('settings.agentFiles.range')} hint={t(`settings.agentFiles.hint.${settings.mode}`)}
          control={<FitSelectDropdown aria-label={t('settings.agentFiles.range')} value={settings.mode} disabled={busy}
            options={READ_MODES.map((value) => ({ value, label: t(`settings.agentFiles.mode.${value}`) }))}
            onChange={(mode) => void run({ action: 'mode', mode: mode as ReadMode })} />} />
        {settings.mode === 'selected' && folders('allowed')}
        <SettingRow label={t('settings.agentFiles.workspace')} hint={pathText(workspace)} control={null} />
        <SettingDivider my={0} />
        {folders('blocked')}
        <SettingRow label={t('settings.agentFiles.protected')}
          hint={protectedOpen ? t('settings.agentFiles.protectedHint') : undefined}
          control={<AppButton size="xs" variant="subtle" aria-expanded={protectedOpen} onClick={() => showProtected(!protectedOpen)}>
            {protectedOpen ? t('common.showLess') : t('settings.agentFiles.show')}
          </AppButton>} />
        <SettingDivider my={0} />
        <SettingRow label={t('settings.agentFiles.check')} hint={t('settings.agentFiles.checkHint')}
          control={<AtComputer as="word"><Group gap={6}>
            {(['file', 'folder'] as const).map((kind) => (
              <AppButton key={kind} size="xs" variant="default" disabled={busy} onClick={() => void run({ action: 'check', kind })}>
                {t(`settings.agentFiles.pick.${kind}`)}
              </AppButton>
            ))}
          </Group></AtComputer>} />
        {check && (
          <Stack gap={6}>
            {pathText(check.path)}
            {(['read', 'write'] as const).map((action) => (
              <StatusLine key={action} tone={check[action] === 'allowed' ? 'success' : 'warning'}>
                {action === 'read' ? t('settings.agentFiles.read') : t('settings.agentFiles.write')} · {t(`settings.agentFiles.reason.${check[action]}`)}
              </StatusLine>
            ))}
          </Stack>
        )}
      </Stack>
      <WebDialog open={remove !== undefined} title={t('settings.agentFiles.removeConfirm')} description={remove ?? ''}
        confirmText={t('settings.agentFiles.remove')} cancelText={t('dialog.cancel')}
        onCancel={() => setRemove(undefined)}
        onConfirm={() => {
          if (remove) void run({ action: 'remove', list: 'blocked', path: remove });
          setRemove(undefined);
        }} />
    </SectionCard>
  );
};
