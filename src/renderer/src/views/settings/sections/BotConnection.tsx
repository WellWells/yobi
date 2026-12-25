import React, { useRef, useState } from 'react';
import { Box, Group, Stack, Text } from '@mantine/core';
import { RefreshCw } from 'lucide-react';
import { AppButton } from '../../../components/AppButton';
import { botApi } from '../../../api/electronApi';
import { useAnnounceOnScreen } from '../../../hooks/useAnnounceOnScreen';
import type { BotPlatform, TelegramRuntimeStatus } from '../../../../../shared/types';

type ConnectionStatus = TelegramRuntimeStatus;

const STATUS_COLOR: Readonly<Record<ConnectionStatus, string>> = {
  running: 'var(--success-text)',
  error: 'var(--error-text)',
  starting: 'var(--warning-text)',
  stopping: 'var(--warning-text)',
  reconnecting: 'var(--warning-text)',
  idle: 'var(--mantine-color-dimmed)',
};

interface LightProps {
  status?: ConnectionStatus;
  enabled: boolean;
  runningLabel?: string;
  t: (key: string) => string;
}

export const BotStatusLight: React.FC<LightProps> = ({ status = 'idle', enabled, runningLabel, t }) => (
  <Group gap={6} align="center" display={enabled ? 'flex' : 'none'}>
    <Box w={7} h={7} bg={STATUS_COLOR[status]} style={{ borderRadius: '50%', flexShrink: 0 }} />
    <Text fz="var(--font-size-sm)" fw={600} c={STATUS_COLOR[status]}>
      {status === 'running' && runningLabel ? runningLabel : t(`settings.bot.status.${status}`)}
    </Text>
  </Group>
);

interface NoticeProps {
  platform: BotPlatform;
  runtime?: { status: ConnectionStatus; errorMessage?: string };
  t: (key: string) => string;
}

export const BotConnectionNotice: React.FC<NoticeProps> = ({ platform, runtime, t }) => {
  const [busy, setBusy] = useState(false);
  const reasonRef = useRef<HTMLParagraphElement>(null);
  useAnnounceOnScreen(reasonRef, true);
  if (!runtime?.errorMessage) return null;
  const retrying = runtime.status === 'reconnecting';
  const reconnect = async (): Promise<void> => {
    setBusy(true);
    try {
      await botApi.reconnect(platform);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Group
      justify="space-between"
      align="center"
      gap={12}
      wrap="nowrap"
      p="8px 10px"
      bg="var(--mantine-color-bg-tertiary)"
      style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: 'var(--radius-sm)' }}
    >
      <Stack gap={2}>
        <Text ref={reasonRef} fz="var(--font-size-sm)" c={retrying ? 'var(--warning-text)' : 'var(--error-text)'}>{runtime.errorMessage}</Text>
        {retrying && <Text fz="var(--font-size-sm)" c="dimmed">{t('settings.bot.retrying')}</Text>}
      </Stack>
      {(retrying || runtime.status === 'error') && (
        <AppButton
          variant="default"
          size="compact-sm"
          leftSection={<RefreshCw size={13} />}
          loading={busy}
          onClick={() => { void reconnect(); }}
          style={{ flexShrink: 0 }}
        >
          {t(retrying ? 'settings.bot.retryNow' : 'settings.bot.reconnect')}
        </AppButton>
      )}
    </Group>
  );
};
