import React from 'react';
import { Stack, Text } from '@mantine/core';
import { AppTextInput } from '../../../components/AppTextInput';
import type { SkillConfigProps } from './types';
import { fillTemplate } from '../../../../../shared/fillTemplate';

export const StickerStoreConfig: React.FC<SkillConfigProps> = ({ step, onChange, t }) => (
  <Stack gap="xs">
    <AppTextInput
      label={t('flow.skill.sticker_store.input')}
      placeholder={t('flow.skill.sticker_store.input.placeholder')}
      value={step.config.input ?? ''}
      onChange={(e) => onChange({ ...step.config, input: e.currentTarget.value })}
      size="sm"
    />
    <AppTextInput
      label={t('flow.skill.sticker_store.folder')}
      placeholder={t('flow.skill.sticker_store.folder.placeholder')}
      value={step.config.folder ?? ''}
      onChange={(e) => onChange({ ...step.config, folder: e.currentTarget.value })}
      size="sm"
    />
    <Text fz="xs" c="var(--text-muted)">
      {fillTemplate(t('flow.skill.sticker_store.hint'), { output: `{{${step.outputKey}}}` })}
    </Text>
  </Stack>
);
