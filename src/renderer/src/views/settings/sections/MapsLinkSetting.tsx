import { Stack } from '@mantine/core';
import { MapPin } from 'lucide-react';
import { MAPS_PHOTO_COUNT_MAX } from '../../../../../shared/types';
import { useLinkRecognitionStore } from '../../../store/linkRecognitionStore';
import { SectionCard, SectionTitle, SelectDropdown, SettingRow, StatusLine, ToggleSwitch } from '../components';
import type { useLinkAnalysisPreferences } from '../hooks/useLinkAnalysisPreferences';

interface Props {
  analysis: ReturnType<typeof useLinkAnalysisPreferences>;
  t: (key: string) => string;
  visible: boolean;
  sectionGap: number;
}

const COUNTS = Array.from({ length: MAPS_PHOTO_COUNT_MAX }, (_unused, i) => String(i + 1));

/**
 * Everything a pasted Google Maps place link does, in one card: whether Yobi analyzes it, then the
 * place photos that come first. Each row under a switch shows only while that switch is on.
 */
export function MapsLinkSetting({ analysis, t, visible, sectionGap }: Props) {
  const analyzed = useLinkRecognitionStore((s) => s.state.maps);
  const loaded = useLinkRecognitionStore((s) => s.loaded);
  const toggle = useLinkRecognitionStore((s) => s.toggle);
  const { preferences } = analysis;
  const disabled = !analysis.ready;

  if (!loaded) return null;

  return (
    <SectionCard style={{ marginBottom: sectionGap, display: visible ? 'block' : 'none' }}>
      <SectionTitle icon={<MapPin size={15} />} label={t('settings.mapsLink.title')} />
      <Stack gap={14}>
        <SettingRow
          label={t('settings.mapsLink.analyze')}
          hint={t('settings.mapsLink.analyze.hint')}
          control={(
            <ToggleSwitch
              aria-label={t('settings.mapsLink.analyze')}
              checked={analyzed}
              onChange={() => { void toggle('maps', !analyzed); }}
            />
          )}
        />
        {analyzed && (
          <SettingRow
            label={t('settings.mapsLink.photos')}
            hint={t('settings.mapsLink.photos.hint')}
            control={(
              <ToggleSwitch
                aria-label={t('settings.mapsLink.photos')}
                checked={preferences.mapsPhotos}
                disabled={disabled}
                onChange={(e) => { void analysis.update({ mapsPhotos: e.currentTarget.checked }); }}
              />
            )}
          />
        )}
        {analyzed && preferences.mapsPhotos && (
          <>
            <SettingRow
              label={t('settings.mapsLink.photoCount')}
              control={(
                <SelectDropdown
                  aria-label={t('settings.mapsLink.photoCount')}
                  value={String(preferences.mapsPhotoCount)}
                  options={COUNTS.map((value) => ({ value, label: value }))}
                  disabled={disabled}
                  onChange={(value) => { void analysis.update({ mapsPhotoCount: Number(value) }); }}
                  w={90}
                />
              )}
            />
            <SettingRow
              label={t('settings.mapsLink.hd')}
              hint={t('settings.mapsLink.hd.hint')}
              control={(
                <ToggleSwitch
                  aria-label={t('settings.mapsLink.hd')}
                  checked={preferences.mapsPhotosHd}
                  disabled={disabled}
                  onChange={(e) => { void analysis.update({ mapsPhotosHd: e.currentTarget.checked }); }}
                />
              )}
            />
          </>
        )}
        {analysis.saveFailed && <StatusLine tone="error">{t('settings.modelDefaults.saveFailed')}</StatusLine>}
      </Stack>
    </SectionCard>
  );
}
