import { useState } from 'react';
import { Stack, Text } from '@mantine/core';
import { Cpu } from 'lucide-react';
import { SectionCard, SectionTitle, SettingRow } from '../components';
import { FitSelectDropdown } from '../FitSelectDropdown';
import { StatusLine } from '../../../components/StatusLine';
import { PROVIDER_DROPDOWN_MAX_HEIGHT, providerSectionsToSelectData } from '../../../config/models';
import { useProviderModels } from '../../../hooks/useProviderModels';
import { useAppStore } from '../../../store/appStore';
import { settingsApi } from '../../../api/electronApi';
import { PROVIDER_ATTACHMENT_POLICIES, isByokTargetUrl, providerFromUrl } from '../../../../../shared/types';
import type { useLinkAnalysisPreferences } from '../hooks/useLinkAnalysisPreferences';

type Preferences = ReturnType<typeof useLinkAnalysisPreferences>;

interface ModelSettingProps {
  value: string;
  label: string;
  hint: string;
  disabled: boolean;
  inheritLabel?: string;
  /** Only the models this keeps are offered (the one already picked always stays). */
  accepts?: (url: string) => boolean;
  onChange: (value: string) => void;
}

function ModelSetting({ value, label, hint, disabled, inheritLabel, accepts, onChange }: ModelSettingProps) {
  const { sections, hiddenSuffix } = useProviderModels(value);
  const offered = accepts
    ? sections
      .map((section) => ({ ...section, models: section.models.filter((model) => model.url === value || accepts(model.url)) }))
      .filter((section) => section.models.length > 0)
    : sections;
  const options = [
    ...(inheritLabel ? [{ value: '', label: inheritLabel }] : []),
    ...providerSectionsToSelectData(offered, hiddenSuffix),
  ];
  return (
    <SettingRow
      label={label}
      hint={hint}
      alignStart
      control={(
        <FitSelectDropdown
          value={value}
          options={options}
          onChange={onChange}
          disabled={disabled}
          aria-label={label}
          maxDropdownHeight={PROVIDER_DROPDOWN_MAX_HEIGHT}
        />
      )}
    />
  );
}

interface Props {
  analysis: Preferences;
  t: (key: string) => string;
  visible: boolean;
  sectionGap: number;
}

export function AnalysisModelSettings({ analysis, t, visible, sectionGap }: Props) {
  const byokModels = useAppStore((s) => s.byokModels);
  const byokGroupModels = useAppStore((s) => s.byokGroupModels);
  // The sticker emoji are named from pictures of the pack: a web page that takes files, or a key that reads pictures.
  const takesPictures = (url: string): boolean => (isByokTargetUrl(url)
    ? [...byokModels, ...byokGroupModels].some((model) => model.url === url && model.imageInput === true)
    : PROVIDER_ATTACHMENT_POLICIES[providerFromUrl(url)].maxFiles > 0);
  const aiUrl = useAppStore((s) => s.aiUrl);
  const aiUrlLoaded = useAppStore((s) => s.aiUrlLoaded);
  const [savingDefault, setSavingDefault] = useState(false);
  const [defaultFailed, setDefaultFailed] = useState(false);

  async function updateDefault(url: string): Promise<void> {
    setSavingDefault(true);
    setDefaultFailed(false);
    try {
      if (!await settingsApi.updateAiUrl(url)) {
        setDefaultFailed(true);
        return;
      }
      useAppStore.getState().setAiUrl(url);
    } catch {
      setDefaultFailed(true);
    } finally {
      setSavingDefault(false);
    }
  }

  return (
    <SectionCard style={{ marginBottom: sectionGap, display: visible ? 'block' : 'none' }}>
      <SectionTitle icon={<Cpu size={15} />} label={t('settings.modelDefaults.title')} />
      <Stack gap={14}>
        <ModelSetting
          value={aiUrl}
          label={t('settings.modelDefaults.default.label')}
          hint={t('settings.modelDefaults.default.hint')}
          disabled={!aiUrlLoaded || savingDefault}
          onChange={(value) => { void updateDefault(value); }}
        />
        <ModelSetting
          value={analysis.preferences.mapsTargetUrl}
          label={t('settings.modelDefaults.maps.label')}
          hint={t('settings.modelDefaults.maps.hint')}
          inheritLabel={t('settings.modelDefaults.followDefault')}
          disabled={!analysis.ready || analysis.busy}
          onChange={(value) => { void analysis.update({ mapsTargetUrl: value }); }}
        />
        <ModelSetting
          value={analysis.preferences.articleTargetUrl}
          label={t('settings.modelDefaults.article.label')}
          hint={t('settings.modelDefaults.article.hint')}
          inheritLabel={t('settings.modelDefaults.followDefault')}
          disabled={!analysis.ready || analysis.busy}
          onChange={(value) => { void analysis.update({ articleTargetUrl: value }); }}
        />
        <ModelSetting
          value={analysis.preferences.stickerEmojiTargetUrl}
          label={t('settings.modelDefaults.stickerEmoji.label')}
          hint={t('settings.modelDefaults.stickerEmoji.hint')}
          inheritLabel={t('settings.modelDefaults.followDefault')}
          accepts={takesPictures}
          disabled={!analysis.ready || analysis.busy}
          onChange={(value) => { void analysis.update({ stickerEmojiTargetUrl: value }); }}
        />
        <Text fz="var(--font-size-sm)" c="dimmed">{t('settings.modelDefaults.inheritHint')}</Text>
        {(analysis.saveFailed || defaultFailed) && (
          <StatusLine tone="error">{t('settings.modelDefaults.saveFailed')}</StatusLine>
        )}
      </Stack>
    </SectionCard>
  );
}
