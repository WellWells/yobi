import React, { useEffect, useState } from 'react';
import { Group, Radio, Stack, Text } from '@mantine/core';
import { LogOut, Trash } from 'lucide-react';
import { AppButton } from '../../../../components/AppButton';
import { AppModal } from '../../../../components/AppModal';
import { fillTemplate } from '../../../../../../shared/fillTemplate';

type History = 'keep' | 'delete';

interface Props {
  name: string | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: (history: History) => void;
  t: (key: string) => string;
}

export const LineLogoutModal: React.FC<Props> = ({ name, busy, onClose, onConfirm, t }) => {
  const [history, setHistory] = useState<History>('keep');
  useEffect(() => {
    if (name !== null) setHistory('keep');
  }, [name]);

  return (
    <AppModal opened={name !== null} onClose={onClose} icon={<LogOut size={16} />} title={t('settings.lineAccounts.logout.title')}>
      <Stack gap="sm">
        <Text fz="var(--font-size-base)" lh={1.6}>{fillTemplate(t('settings.lineAccounts.logout.body'), { name: name ?? '' })}</Text>
        <Radio.Group value={history} onChange={(value) => setHistory(value === 'delete' ? 'delete' : 'keep')}>
          <Stack gap={10}>
            <Radio value="keep" label={t('settings.lineAccounts.logout.keep')} description={t('settings.lineAccounts.logout.keepHint')} />
            <Radio value="delete" label={t('settings.lineAccounts.logout.delete')} description={t('settings.lineAccounts.logout.deleteHint')} />
          </Stack>
        </Radio.Group>
        <Group justify="flex-end" gap="xs" mt="xs">
          <AppButton variant="default" onClick={onClose}>{t('settings.lineAccounts.cancel')}</AppButton>
          <AppButton color="red" loading={busy} onClick={() => onConfirm(history)}>{t('settings.lineAccounts.logout.confirm')}</AppButton>
        </Group>
      </Stack>
    </AppModal>
  );
};

interface DeleteProps {
  name: string | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
  t: (key: string) => string;
}

export const LineDeleteHistoryModal: React.FC<DeleteProps> = ({ name, busy, onClose, onConfirm, t }) => (
  <AppModal opened={name !== null} onClose={onClose} icon={<Trash size={16} />} title={t('settings.lineAccounts.deleteHistory.title')}>
    <Stack gap="sm">
      <Text fz="var(--font-size-base)" lh={1.6}>{fillTemplate(t('settings.lineAccounts.deleteHistory.body'), { name: name ?? '' })}</Text>
      <Group justify="flex-end" gap="xs" mt="xs">
        <AppButton variant="default" onClick={onClose}>{t('settings.lineAccounts.cancel')}</AppButton>
        <AppButton color="red" loading={busy} onClick={onConfirm}>{t('settings.lineAccounts.deleteHistory.confirm')}</AppButton>
      </Group>
    </Stack>
  </AppModal>
);
