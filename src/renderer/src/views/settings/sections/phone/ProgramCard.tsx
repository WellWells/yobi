import React, { useState } from 'react';
import { Box, Group, Stack, Text } from '@mantine/core';
import { Terminal } from 'lucide-react';
import { AppButton } from '../../../../components/AppButton';
import { hostPlatform } from '../../../../utils/hostPlatform';
import { isComposingKey } from '../../../../utils/imeKeys';
import { AppTextInput } from '../../components';
import type { YobiApiSettings } from '../../hooks/useYobiApiSettings';
import { CardHeader, CopyLine, InnerBox, Plain } from './parts';
import { claudeCodeCommand, codexConfig, exampleRequest } from './phoneSettingsView';

interface Props {
  api: YobiApiSettings;
  t: (key: string) => string;
}

export const ProgramCard: React.FC<Props> = ({ api, t }) => {
  const [name, setName] = useState('');
  const { issued } = api;
  const enabled = Boolean(api.settings?.enabled);
  const ready = enabled && name.trim() !== '' && !api.busy;

  const create = (): void => {
    if (!ready) return;
    void api.createKey(name.trim());
    setName('');
  };

  return (
    <>
      <CardHeader icon={Terminal} title={t('settings.api.program.title')} />
      <Stack gap={12} mt={10}>
        <Plain>{t('settings.api.program.lead')}</Plain>
        {issued ? (
          <InnerBox>
            <Stack gap={10}>
              <Text fz="var(--font-size-md)" fw={600} c="var(--mantine-color-default-color)">{issued.name}</Text>
              <Text fz="var(--font-size-sm)" c="var(--warning-text)" lh={1.6}>{t('settings.api.key.once')}</Text>
              <CopyLine label={t('settings.api.program.claudeCode')} value={claudeCodeCommand(issued)} t={t} />
              <CopyLine label={t('settings.api.program.codex')} value={codexConfig(issued)} t={t} />
              <Plain>{t('settings.api.program.again')}</Plain>
              <Plain>{t('settings.api.key.programHint')}</Plain>
              <CopyLine label={t('settings.api.key.url')} value={issued.askUrl} t={t} />
              {issued.phoneAskUrl && <CopyLine label={t('settings.api.program.elsewhere')} value={issued.phoneAskUrl} t={t} />}
              <CopyLine label={t('settings.api.key.key')} value={issued.key} t={t} />
              <CopyLine
                label={t('settings.api.program.example')}
                value={exampleRequest(issued, t('settings.api.program.question'), hostPlatform)}
                t={t}
              />
              <Group>
                <AppButton variant="default" size="compact-sm" onClick={api.dismissKey}>{t('settings.api.key.done')}</AppButton>
              </Group>
            </Stack>
          </InnerBox>
        ) : (
          <Group gap={8} align="center">
            <Box style={{ flex: '1 1 200px', maxWidth: 260 }}>
              <AppTextInput
                aria-label={t('settings.api.key.name')}
                placeholder={t('settings.api.key.name.placeholder')}
                value={name}
                maxLength={40}
                onChange={(event) => setName(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (!isComposingKey(event.nativeEvent) && event.key === 'Enter') create();
                }}
              />
            </Box>
            <AppButton variant="default" onClick={create} disabled={!ready}>{t('settings.api.key.create')}</AppButton>
          </Group>
        )}
        {}
        {!enabled && <Plain>{t('settings.api.program.off')}</Plain>}
      </Stack>
    </>
  );
};
