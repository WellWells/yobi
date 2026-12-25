import React, { useEffect, useState } from 'react';
import { Alert, Box, Flex, Loader, Stack, Text } from '@mantine/core';
import { RotateCcw } from 'lucide-react';
import { AppButton } from '../components/AppButton';
import { useI18nStore } from '../store/i18nStore';
import { ConnectionHelp } from './ConnectionHelp';
import { loadAnew, useWebSession } from './webSession';

const QUIET_MS = 1_500;

function useLate(): boolean {
  const [late, setLate] = useState(() => performance.now() >= QUIET_MS);
  useEffect(() => {
    if (late) return;
    const timer = window.setTimeout(() => setLate(true), QUIET_MS - performance.now());
    return () => window.clearTimeout(timer);
  }, [late]);
  return late;
}

function LoadFailed(): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  return (
    <Alert color="var(--mantine-color-warning)" variant="light" role="alert" p={16}>
      <Stack gap={12}>
        <Text fw={600} fz="var(--font-size-md)">{t('web.open.failed.title')}</Text>
        <Text fz="var(--font-size-base)" c="var(--text-secondary)">{t('web.open.failed.body')}</Text>
        <AppButton variant="light" leftSection={<RotateCcw size={16} />} onClick={() => { void loadAnew(); }}>
          {t('web.open.failed.retry')}
        </AppButton>
      </Stack>
    </Alert>
  );
}

export function Opening({ failed, onRetry }: { failed: boolean; onRetry: () => Promise<void> }): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const away = useWebSession((s) => s.link !== 'on');
  const late = useLate();
  return (
    <Flex
      component="main"
      h="var(--app-height, 100dvh)"
      top="var(--app-page-top, 0)"
      pos="relative"
      p="calc(24px + var(--safe-top, 0px)) 24px calc(24px + var(--safe-bottom, 0px))"
      bg="var(--mantine-color-body)"
      style={{ overflowY: 'auto' }}
    >
      {}
      <Box m="auto" maw={440}>
        {away ? <ConnectionHelp onRetry={onRetry} />
          : failed ? <LoadFailed />
            : late && <Loader role="img" aria-label={t('web.signIn.busy')} />}
      </Box>
    </Flex>
  );
}
