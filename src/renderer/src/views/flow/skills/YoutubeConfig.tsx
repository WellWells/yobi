import React from 'react';
import { Stack, Text } from '@mantine/core';
import { AppTextInput } from '../../../components/AppTextInput';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { useGeminiChoices } from './useGeminiChoices';
import { isValidVideoUrlOrVar, videoSiteOf } from './validation';
import type { SkillConfigProps } from './types';
import { pickerUrl } from '../../../../../shared/types';
import { fillTemplate } from '../../../../../shared/fillTemplate';

export function youtubeFallbackShown(url: string): 'yes' | 'variable' | 'no' {
  const trimmed = url.trim();
  if (trimmed.includes('{{')) return 'variable';
  if (!trimmed) return 'yes';
  const site = videoSiteOf(trimmed);
  return site === null || site === 'youtube' ? 'yes' : 'no';
}

export const YoutubeConfig: React.FC<SkillConfigProps> = ({ step, onChange, t }) => {
  const url = step.config.url ?? '';
  const urlError = !isValidVideoUrlOrVar(url);
  const fallback = pickerUrl(step.config.fallbackProvider ?? '');
  const fallbackShown = youtubeFallbackShown(url);

  const { options, noKey, problem } = useGeminiChoices(fallback, t);
  let fallbackDesc = t('flow.skill.youtube.fallback.desc');
  if (fallbackShown === 'variable') fallbackDesc = t('flow.skill.youtube.fallback.desc.youtubeOnly');
  if (noKey) fallbackDesc = t('flow.skill.youtube.fallback.needKey');
  const output = `{{${step.outputKey}}}`;

  return (
    <Stack gap="xs">
      <AppTextInput
        label={t('flow.skill.youtube.url')}
        placeholder={t('flow.skill.youtube.url.placeholder')}
        value={url}
        onChange={(e) => onChange({ ...step.config, url: e.currentTarget.value })}
        size="sm"
        mono
        error={urlError ? t('flow.skill.youtube.url.error') : undefined}
      />
      {fallbackShown !== 'no' && (
        <SelectDropdown
          label={t('flow.skill.youtube.fallback')}
          description={fallbackDesc}
          options={[{ value: '', label: t('flow.skill.youtube.fallback.none') }, ...options]}
          value={fallback}
          onChange={(value) => onChange({ ...step.config, fallbackProvider: value })}
          error={problem ? t(problem === 'removed' ? 'flow.skill.youtube.fallback.missing' : 'flow.skill.youtube.fallback.noGemini') : undefined}
          disabled={noKey && !fallback}
          size="sm"
        />
      )}
      <Text fz="xs" c="var(--text-muted)">
        {fillTemplate(t('flow.skill.youtube.hint'), {
          output,
          title: `{{${step.outputKey}.title}}`,
          flag: `{{${step.outputKey}.isFailed}}`,
        })}
      </Text>
    </Stack>
  );
};
