import React, { useState } from 'react';
import { Alert, Box, Group, List, Stack, Text } from '@mantine/core';
import { RotateCcw, Unplug } from 'lucide-react';
import { AppButton } from '../components/AppButton';
import { Z_WEB_CONNECTION } from '../config/zLayers';
import { useI18nStore } from '../store/i18nStore';
import { connectionChecks } from './connectionChecks';
import { useWebSession } from './webSession';

interface Props {
  brief?: boolean;
  onRetry: () => Promise<void>;
}

export function ConnectionHelp({ brief = false, onRetry }: Props): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const link = useWebSession((s) => s.link);
  const [trying, setTrying] = useState(false);
  const [asked, setAsked] = useState(!brief);
  const checks = connectionChecks({ proxy: link === 'proxy', online: navigator.onLine, host: location.hostname });

  return (
    <Alert color="var(--mantine-color-warning)" variant="light" role="alert" p={asked ? 16 : 10}>
      <Stack gap={12}>
        <Group gap={10} wrap="nowrap">
          <Unplug size={20} color="var(--warning-text)" style={{ flexShrink: 0 }} />
          <Text fw={600} fz="var(--font-size-md)" flex={1}>{t('web.away.title')}</Text>
          {!asked && <AppButton variant="default" onClick={() => setAsked(true)}>{t('web.away.how')}</AppButton>}
        </Group>
        {asked && (
          <>
            <Text fz="var(--font-size-base)" c="var(--text-secondary)">{t('web.away.lead')}</Text>
            <List type={checks.length > 1 ? 'ordered' : 'unordered'} spacing={8} fz="var(--font-size-base)" pr={4}>
              {checks.map((check) => <List.Item key={check}>{t(`web.away.check.${check}`)}</List.Item>)}
            </List>
            <AppButton
              variant="light"
              loading={trying}
              leftSection={<RotateCcw size={16} />}
              onClick={() => { setTrying(true); void onRetry().finally(() => setTrying(false)); }}
            >
              {t('web.away.retry')}
            </AppButton>
          </>
        )}
      </Stack>
    </Alert>
  );
}

export function ConnectionNotice({ onRetry }: { onRetry: () => Promise<void> }): React.ReactElement | null {
  const away = useWebSession((s) => s.link !== 'on');
  if (!away) return null;
  return (
    <Box
      pos="fixed"
      left="50%"
      w="min(440px, calc(100vw - 24px))"
      bg="var(--mantine-color-body)"
      style={{
        top: 'calc(env(safe-area-inset-top) + 8px)',
        transform: 'translateX(-50%)',
        zIndex: Z_WEB_CONNECTION,
        borderRadius: 'var(--radius)',
        boxShadow: 'var(--mantine-shadow-md)',
      }}
    >
      <ConnectionHelp brief onRetry={onRetry} />
    </Box>
  );
}
