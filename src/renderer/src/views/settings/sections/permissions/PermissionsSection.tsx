import React, { useEffect, useState } from 'react';
import { Stack, Text } from '@mantine/core';
import { ShieldCheck, Terminal } from 'lucide-react';
import { ACCESS_TOOLS, limitsAgentFiles, limitsAgentFlows } from '../../../../../../shared/agentAccess';
import type { AccessRequest, AgentAccessView } from '../../../../../../shared/agentAccess';
import { SearchSection } from '../../FreezeWhileHidden';
import { SectionCard, SectionNote, SectionTitle, SettingDivider, SettingRow, StatusLine, ToggleSwitch } from '../../components';
import { TAG_SETS } from '../../hooks/useSettingsNav';
import { AppButton } from '../../../../components/AppButton';
import { skillsApi } from '../../../../api/electronApi';
import { AgentAccessCard } from './AgentAccessCard';
import { TrustedCommandsCard } from './TrustedCommandsCard';
import { TrustedConnectorsCard } from './TrustedConnectorsCard';

interface Props {
  t: (key: string) => string;
  showSection: (tags: readonly string[], category: 'permissions') => boolean;
  sectionGap: number;
  navigate: (category: 'bots' | 'connectors') => void;
}

export const PermissionsSection: React.FC<Props> = ({ t, showSection, sectionGap, navigate }) => {
  const [view, setView] = useState<AgentAccessView>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [rulesOpen, showRules] = useState(false);
  const access = view?.settings;
  const limited = access && limitsAgentFiles(access);
  const run = async (request: AccessRequest): Promise<void> => {
    setBusy(true);
    try {
      const next = await skillsApi.agentAccess(request);
      setView(next);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => { void run({ action: 'get' }); }, []);
  const issue = failed ? 'failed' : view?.issue;
  const gap = { marginBottom: sectionGap };
  const rules = [
    { label: t('settings.agentRules.ask'), hints: [t('settings.agentRules.ask.actions'), t('settings.agentRules.ask.programs')] },
    { label: t('settings.agentRules.never'), hints: [t('settings.agentRules.never.hint')] },
  ];
  return (
    <>
      {issue && (
        <SettingRow label={t('settings.agentFiles.title')} hint={t(`settings.agentFiles.issue.${issue}`)}
          control={<AppButton size="xs" variant="default" disabled={busy} onClick={() => void run({ action: 'get' })}>{t('settings.agentFiles.refresh')}</AppButton>} />
      )}
      <SearchSection shown={showSection(TAG_SETS.agentFiles, 'permissions')}>
        {view && <AgentAccessCard t={t} view={view} busy={busy} run={run} sectionGap={sectionGap} />}
      </SearchSection>
      <SearchSection shown={showSection(TAG_SETS.agentTools, 'permissions')}>
        {access && (
          <SectionCard style={gap}>
            <SectionTitle icon={<Terminal size={15} />} label={t('settings.agentTools.title')} />
            <Stack gap={12}>
              {ACCESS_TOOLS.map((tool) => {
                const locked = tool === 'shell' && limited;
                const label = t(`settings.agentTools.${tool}`);
                return (
                  <SettingRow key={tool} label={label}
                    hint={locked ? t('settings.agentTools.locked') : undefined}
                    control={<ToggleSwitch aria-label={label} checked={!locked && access[tool]} disabled={busy || locked}
                      onChange={(event) => void run({ action: 'tool', tool, enabled: event.currentTarget.checked })} />} />
                );
              })}
              {limitsAgentFlows(access) && <StatusLine tone="warning">{t('settings.agentTools.flows')}</StatusLine>}
              <SettingDivider my={0} />
              <SettingRow label={t('settings.agentTools.bot')} hint={t('settings.agentTools.botHint')}
                control={<AppButton size="xs" variant="default" onClick={() => navigate('bots')}>{t('settings.group.bots')}</AppButton>} />
            </Stack>
          </SectionCard>
        )}
      </SearchSection>
      <TrustedCommandsCard t={t} shown={showSection(TAG_SETS.trustedCommands, 'permissions')} sectionGap={sectionGap}
        paused={!!access && (!!limited || !access.shell)} />
      <TrustedConnectorsCard t={t} shown={showSection(TAG_SETS.trustedConnectors, 'permissions')} sectionGap={sectionGap}
        manage={() => navigate('connectors')} />
      <SearchSection shown={showSection(TAG_SETS.agentRules, 'permissions')}>
        <SectionCard style={gap}>
          <SectionTitle icon={<ShieldCheck size={15} />} label={t('settings.agentRules.title')} mb={rulesOpen ? 12 : 0}
            rightSection={<AppButton size="xs" variant="subtle" aria-expanded={rulesOpen} onClick={() => showRules(!rulesOpen)}>
              {rulesOpen ? t('common.showLess') : t('settings.agentRules.view')}
            </AppButton>} />
          {rulesOpen && <SectionNote mb={12}>{t('settings.agentRules.hint')}</SectionNote>}
          {rulesOpen && (
            <Stack gap={12}>
              {rules.map((rule) => (
                <SettingRow key={rule.label} label={rule.label}
                  hint={rule.hints.map((hint) => <Text key={hint} span inherit display="block">{hint}</Text>)} control={null} />
              ))}
            </Stack>
          )}
        </SectionCard>
      </SearchSection>
    </>
  );
};
