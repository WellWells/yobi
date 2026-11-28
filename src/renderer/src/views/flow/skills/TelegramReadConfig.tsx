import React, { useMemo } from 'react';
import { Stack, Text } from '@mantine/core';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { TelegramGroupPicker } from '../../../components/TelegramGroupPicker';
import { DEFAULT_TELEGRAM_READ_RANGE, TELEGRAM_READ_RANGES } from '../../../../../shared/telegramReadRange';
import type { SkillConfigProps } from './types';
import { fillTemplate } from '../../../../../shared/fillTemplate';

function splitIds(value: string): string[] {
  return value.split(',').map((id) => id.trim()).filter(Boolean);
}

/**
 * The `telegram_read` step: which groups, which window. Selecting no group reads every group the
 * bot kept messages from.
 */
export const TelegramReadConfig: React.FC<SkillConfigProps> = ({ step, onChange, t, flowVariables }) => {
  const selected = useMemo(() => splitIds(step.config.chat ?? ''), [step.config.chat]);

  return (
    <Stack gap="xs">
      <TelegramGroupPicker
        label={t('flow.skill.telegram_read.chat')}
        value={selected}
        onChange={(next) => onChange({ ...step.config, chat: next.join(',') })}
        placeholder={t('flow.skill.telegram_read.chat.placeholder')}
        hint={t('flow.skill.telegram_read.chat.hint')}
        {...(flowVariables ? { variables: flowVariables } : {})}
      />

      <SelectDropdown
        label={t('flow.skill.telegram_read.range')}
        options={TELEGRAM_READ_RANGES.map((range) => ({ value: range, label: t(`flow.skill.telegram_read.range.${range}`) }))}
        value={step.config.range || DEFAULT_TELEGRAM_READ_RANGE}
        onChange={(next) => onChange({ ...step.config, range: next })}
        size="sm"
      />

      <Text fz="xs" c="var(--text-muted)">
        {fillTemplate(t('flow.skill.telegram_read.outputHint'), { outputKey: `{{${step.outputKey}}}` })}
      </Text>
    </Stack>
  );
};
