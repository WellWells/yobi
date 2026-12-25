import React, { useState } from 'react';
import { Flex, Stack } from '@mantine/core';
import { rereadConversation } from '../../hooks/openConversationFile';
import { useAppStore } from '../../store/appStore';
import { useI18nStore } from '../../store/i18nStore';
import { AppButton } from '../AppButton';
import { StatusLine } from '../StatusLine';

export function ConversationOpening({ path }: { path: string }): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const failed = useAppStore((s) => s.contentFailed);
  const [trying, setTrying] = useState(false);
  const readAgain = (): void => {
    setTrying(true);
    void rereadConversation(path).finally(() => setTrying(false));
  };
  return (
    <Flex align="center" justify="center" h="100%" c="dimmed" fz="var(--font-size-md)">
      {failed ? (
        <Stack gap={12} align="center" p={24}>
          <StatusLine tone="warning">{t('chat.open.failed')}</StatusLine>
          <AppButton variant="default" loading={trying} onClick={readAgain}>{t('chat.open.retry')}</AppButton>
        </Stack>
      ) : t('main.loading')}
    </Flex>
  );
}
