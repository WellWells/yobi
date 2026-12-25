import React from 'react';
import { Stack } from '@mantine/core';
import { Plug } from 'lucide-react';
import { SearchSection } from '../../FreezeWhileHidden';
import { AppButton } from '../../../../components/AppButton';
import { AtComputer, SectionCard, SectionNote, SectionTitle, SettingDivider, SettingRow } from '../../components';
import { mcpApi } from '../../../../api/electronApi';
import { useMcpStore } from '../../../../store/useMcpStore';
import { fillTemplate } from '../../../../../../shared/fillTemplate';

interface Props {
  t: (key: string) => string;
  shown: boolean;
  manage: () => void;
  sectionGap: number;
}

export const TrustedConnectorsCard: React.FC<Props> = ({ t, shown, sectionGap, manage }) => {
  const servers = useMcpStore((s) => s.servers);
  const trusted = servers.filter((server) => server.autoApproveWrites === true);

  return (
    <SearchSection shown={shown}>
      <SectionCard style={{ marginBottom: sectionGap }}>
        <SectionTitle icon={<Plug size={15} />} label={t('settings.trustedConnectors.title')}
          rightSection={<AppButton size="xs" variant="subtle" onClick={manage}>{t('settings.trustedConnectors.manage')}</AppButton>} />
        <SectionNote mb={trusted.length > 0 ? 12 : 0}>
          {trusted.length ? t('settings.trustedConnectors.hint') : t('settings.trustedConnectors.empty')}
        </SectionNote>
        {trusted.length > 0 && <Stack gap={12}>
          {trusted.map((server, index) => (
            <React.Fragment key={server.id}>
              {index > 0 && <SettingDivider my={0} />}
              <SettingRow
                label={server.name}
                control={(
                  <AtComputer as="word">
                    <AppButton
                      variant="default"
                      size="xs"
                      aria-label={fillTemplate(t('common.labelValue'), { label: t('settings.trustedCommands.remove'), value: server.name })}
                      onClick={() => { void mcpApi.askBeforeWrites(server.id); }}
                    >
                      {t('settings.trustedCommands.remove')}
                    </AppButton>
                  </AtComputer>
                )}
              />
            </React.Fragment>
          ))}
        </Stack>}
      </SectionCard>
    </SearchSection>
  );
};
