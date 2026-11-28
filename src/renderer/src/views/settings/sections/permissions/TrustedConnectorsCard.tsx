import React from 'react';
import { Stack, Text } from '@mantine/core';
import { Plug } from 'lucide-react';
import { SearchSection } from '../../FreezeWhileHidden';
import { AppButton } from '../../../../components/AppButton';
import { SectionCard, SectionTitle, SettingDivider, SettingRow } from '../../components';
import { mcpApi } from '../../../../api/electronApi';
import { useMcpStore } from '../../../../store/useMcpStore';

interface Props {
  t: (key: string) => string;
  shown: boolean;
  sectionGap: number;
}

/**
 * The connectors whose ordinary edits run without asking. The same switch as the one on each
 * connector's form; here it can only be turned off, so this page never widens anything.
 */
export const TrustedConnectorsCard: React.FC<Props> = ({ t, shown, sectionGap }) => {
  const servers = useMcpStore((s) => s.servers);
  const trusted = servers.filter((server) => server.autoApproveWrites === true);

  return (
    <SearchSection shown={shown}>
      <SectionCard style={{ marginBottom: sectionGap }}>
        <SectionTitle icon={<Plug size={15} />} label={t('settings.trustedConnectors.title')} />
        <Stack gap={12}>
          <Text fz="var(--font-size-sm)" c="var(--text-muted)" lh={1.6}>{t('settings.trustedConnectors.hint')}</Text>
          {trusted.length === 0 && (
            <Text fz="var(--font-size-sm)" c="dimmed" fs="italic">{t('settings.trustedConnectors.empty')}</Text>
          )}
          {trusted.map((server, index) => (
            <React.Fragment key={server.id}>
              {index > 0 && <SettingDivider my={0} />}
              <SettingRow
                label={server.name}
                control={(
                  // Words, not a trash can: beside a connector's name that reads as deleting the connector.
                  <AppButton
                    variant="default"
                    size="xs"
                    aria-label={`${t('settings.trustedCommands.remove')}: ${server.name}`}
                    // The status broadcast that follows updates the store.
                    onClick={() => { void mcpApi.askBeforeWrites(server.id); }}
                  >
                    {t('settings.trustedCommands.remove')}
                  </AppButton>
                )}
              />
            </React.Fragment>
          ))}
        </Stack>
      </SectionCard>
    </SearchSection>
  );
};
