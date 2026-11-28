import React from 'react';
import { Stack, Text } from '@mantine/core';
import { ShieldCheck } from 'lucide-react';
import { SearchSection } from '../../FreezeWhileHidden';
import { SectionCard, SectionTitle, SettingDivider, SettingRow } from '../../components';
import { TAG_SETS } from '../../hooks/useSettingsNav';
import { TrustedCommandsCard } from './TrustedCommandsCard';
import { TrustedConnectorsCard } from './TrustedConnectorsCard';

interface Props {
  t: (key: string) => string;
  showSection: (tags: readonly string[], category: 'permissions') => boolean;
  sectionGap: number;
}

/**
 * Everything the Agent does on this computer without asking first, and the rules nobody can change.
 * Nothing here widens what it may do: grants are made where a command or a change is confirmed (or
 * on the connector itself) and only taken back here.
 */
export const PermissionsSection: React.FC<Props> = ({ t, showSection, sectionGap }) => {
  const rules = [
    { label: t('settings.agentRules.ask'), hints: [t('settings.agentRules.ask.actions'), t('settings.agentRules.ask.programs')] },
    { label: t('settings.agentRules.never'), hints: [t('settings.agentRules.never.hint')] },
  ];
  return (
    <>
      <TrustedCommandsCard t={t} shown={showSection(TAG_SETS.trustedCommands, 'permissions')} sectionGap={sectionGap} />
      <TrustedConnectorsCard t={t} shown={showSection(TAG_SETS.trustedConnectors, 'permissions')} sectionGap={sectionGap} />
      <SearchSection shown={showSection(TAG_SETS.agentRules, 'permissions')}>
        <SectionCard style={{ marginBottom: sectionGap }}>
          <SectionTitle icon={<ShieldCheck size={15} />} label={t('settings.agentRules.title')} />
          <Stack gap={12}>
            <Text fz="var(--font-size-sm)" c="var(--text-muted)" lh={1.6}>{t('settings.agentRules.hint')}</Text>
            {rules.map((rule, index) => (
              <React.Fragment key={rule.label}>
                {index > 0 && <SettingDivider my={0} />}
                <SettingRow
                  label={rule.label}
                  hint={rule.hints.map((hint) => <Text key={hint} span inherit display="block">{hint}</Text>)}
                  control={null}
                />
              </React.Fragment>
            ))}
          </Stack>
        </SectionCard>
      </SearchSection>
    </>
  );
};
