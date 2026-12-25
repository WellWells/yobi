import React from 'react';
import { Stack } from '@mantine/core';
import { SlidersHorizontal } from 'lucide-react';
import { AppTextarea } from '../../../components/AppTextarea';
import { AppTextInput } from '../../../components/AppTextInput';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { SectionCard, SectionTitle, SegmentedControl, SettingField, SettingRow, ToggleSwitch } from '../components';
import type { useAnswerPrefs } from '../hooks/useAnswerPrefs';

export const PROMPT_INPUT_STYLES = {
  input: {
    background: 'var(--mantine-color-body)',
    borderWidth: '1.5px',
    borderRadius: 'var(--field-radius, var(--radius-sm))',
    color: 'var(--mantine-color-default-color)',
    fontSize: 'var(--font-size-base)',
  },
} as const;

interface PersonaCardProps {
  prefs: ReturnType<typeof useAnswerPrefs>;
  t: (key: string) => string;
  localeLabel: string;
  sectionGap: number;
  customAction?: React.ReactNode;
  limits?: { nickname: number; instructions: number };
}

export const PersonaCard: React.FC<PersonaCardProps> = ({ prefs, t, localeLabel, sectionGap, customAction, limits }) => (
  <SectionCard style={{ marginBottom: sectionGap }}>
    <SectionTitle icon={<SlidersHorizontal size={15} />} label={t('settings.prompt.persona.title')} />

    <Stack gap={12}>
      <SettingRow
        label={t('settings.prompt.localeSync.title')}
        hint={fillTemplate(t('settings.prompt.localeSync.hint'), { locale: localeLabel })}
        alignStart
        control={
          <ToggleSwitch
            aria-label={t('settings.prompt.localeSync.title')}
            checked={prefs.syncSystemLanguageToModel}
            onChange={() => { void prefs.handleToggleSyncSystemLanguageToModel(); }}
          />
        }
      />

      <SettingField label={t('settings.prompt.nickname.label')}>
        <AppTextInput
          value={prefs.promptPrefs.nickname ?? ''}
          maxLength={limits?.nickname}
          tone="body"
          onChange={(e) => prefs.setPromptPrefs({ ...prefs.promptPrefs, nickname: e.target.value })}
          onBlur={(e) => {
            const next = { ...prefs.promptPrefs, nickname: e.target.value };
            prefs.setPromptPrefs(next);
            void prefs.savePromptPrefs(next);
          }}
          placeholder={t('settings.prompt.nickname.placeholder')}
        />
      </SettingField>

      <SettingField label={t('settings.prompt.tone.label')}>
        <SegmentedControl
          value={prefs.promptPrefs.tone}
          options={[
            { value: 'default', label: t('settings.prompt.tone.default') },
            { value: 'professional', label: t('settings.prompt.tone.professional') },
            { value: 'casual', label: t('settings.prompt.tone.casual') },
            { value: 'direct', label: t('settings.prompt.tone.direct') },
          ]}
          onChange={prefs.handleToneChange}
        />
      </SettingField>

      <SettingField label={t('settings.prompt.length.label')}>
        <SegmentedControl
          value={prefs.promptPrefs.length}
          options={[
            { value: 'auto', label: t('settings.prompt.length.auto') },
            { value: 'concise', label: t('settings.prompt.length.concise') },
            { value: 'detailed', label: t('settings.prompt.length.detailed') },
          ]}
          onChange={prefs.handleLengthChange}
        />
      </SettingField>

      <SettingField
        label={t('settings.prompt.custom.label')}
        action={customAction}
      >
        <AppTextarea
          value={prefs.promptPrefs.customInstructions}
          onChange={(e) => prefs.setPromptPrefs({ ...prefs.promptPrefs, customInstructions: e.target.value })}
          onBlur={(e) => {
            const next = { ...prefs.promptPrefs, customInstructions: e.target.value };
            prefs.setPromptPrefs(next);
            void prefs.savePromptPrefs(next);
          }}
          placeholder={t('settings.prompt.custom.placeholder')}
          autosize
          minRows={3}
          maxRows={10}
          maxLength={limits?.instructions}
          styles={PROMPT_INPUT_STYLES}
        />
      </SettingField>
    </Stack>
  </SectionCard>
);
