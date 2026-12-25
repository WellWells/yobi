import React, { useEffect } from 'react';
import { Stack, Text } from '@mantine/core';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { StatusLine } from '../../../components/StatusLine';
import { ToggleSwitch } from '../../../components/ToggleSwitch';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { useAgentSkillsStore } from '../../../store/agentSkillsStore';
import { useFlowStore } from '../../../store/useFlowStore';
import { flowSkillChoices, scriptsNotRun } from '../flowSkillChoices';
import { bundledSkillName } from '../../settings/sections/skills/skillText';
import { innermostLoop } from '../stepSummary/structure';
import type { SkillConfigProps } from './types';
import { llmFlag, llmLabel } from './llmParams';

type Props = Pick<SkillConfigProps, 'step' | 'onChange' | 't'>;

function useInLoop(stepId: string): boolean {
  return useFlowStore((s) => {
    const steps = s.flows.find((flow) => flow.id === s.selectedFlowId)?.steps ?? [];
    const index = steps.findIndex((step) => step.id === stepId);
    return index >= 0 && innermostLoop(steps, index) !== null;
  });
}

const SkillPicker: React.FC<Props> = ({ step, onChange, t }) => {
  const skills = useAgentSkillsStore((s) => s.skills);
  const inLoop = useInLoop(step.id);
  const chosen = (step.config.skill ?? '').trim();
  const choices = flowSkillChoices(skills ?? []);
  const current = choices.find((skill) => skill.name === chosen);
  const missing = chosen !== '' && !current;
  const notRun = current ? scriptsNotRun(current) : [];

  useEffect(() => useAgentSkillsStore.getState().initialize(), []);

  return (
    <Stack gap={4} data-llm-tools="">
      <SelectDropdown
        label={t(llmLabel('skill'))}
        options={[
          { value: '', label: t('flow.skill.llm.skill.auto') },
          ...choices.map((skill) => ({ value: skill.name, label: bundledSkillName(skill, t) })),
          ...(missing ? [{ value: chosen, label: chosen }] : []),
        ]}
        value={chosen}
        onChange={(value) => onChange({ ...step.config, skill: value })}
        error={missing && skills !== null ? t('flow.skill.llm.skill.missing') : undefined}
        size="sm"
      />
      {notRun.length > 0 && (
        <StatusLine tone="warning">{fillTemplate(t('flow.skill.llm.skill.scripts'), { programs: notRun.join(', ') })}</StatusLine>
      )}
      <Text fz="xs" c="var(--text-muted)">{t('flow.skill.llm.useTools.limits')}</Text>
      {inLoop && <StatusLine tone="warning">{t('flow.skill.llm.useTools.loop')}</StatusLine>}
    </Stack>
  );
};

export const LlmTools: React.FC<Props> = (props) => {
  const { step, onChange, t } = props;
  const on = llmFlag(step.config, 'useTools');
  return (
    <Stack gap="xs">
      <Stack gap={2}>
        <ToggleSwitch
          label={t(llmLabel('useTools'))}
          size="sm"
          checked={on}
          onChange={(e) => onChange({ ...step.config, useTools: e.currentTarget.checked ? 'true' : 'false' })}
        />
        <Text fz="xs" c="var(--text-muted)">{t('flow.skill.llm.useTools.hint')}</Text>
      </Stack>
      {on && <SkillPicker {...props} />}
    </Stack>
  );
};
