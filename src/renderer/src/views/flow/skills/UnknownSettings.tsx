import React from 'react';
import { Group } from '@mantine/core';
import { AppButton } from '../../../components/AppButton';
import { StatusLine } from '../../../components/StatusLine';
import { undeclaredKeys } from '../../../../../shared/actions';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import type { SkillInstance } from '../../../../../shared/types';

interface Props {
  step: SkillInstance;
  onChange: (config: Record<string, string>) => void;
  t: (key: string) => string;
}

export const UnknownSettings: React.FC<Props> = ({ step, onChange, t }) => {
  const keys = undeclaredKeys(step.type, step.config);
  if (keys.length === 0) return null;
  const remove = (): void => {
    const next = { ...step.config };
    for (const key of keys) delete next[key];
    onChange(next);
  };
  return (
    <Group data-unknown-settings="" gap="xs" wrap="nowrap" justify="space-between" align="flex-start">
      <StatusLine tone="warning">{fillTemplate(t('flow.step.unknownSettings'), { keys: keys.join(', ') })}</StatusLine>
      <AppButton variant="subtle" size="compact-xs" onClick={remove}>{t('flow.step.unknownSettings.remove')}</AppButton>
    </Group>
  );
};
