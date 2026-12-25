import React from 'react';
import { Box, Stack } from '@mantine/core';
import { Link2, Palette, Sparkles } from 'lucide-react';
import {
  ShortcutNoteLine, ShortcutRecorderControl, shortcutNote, useShortcutRecorder,
} from '../../../components/settings/ShortcutRecorder';
import { shortcutById } from '../../../../../shared/shortcuts';
import {
  AtComputer, SectionCard, SectionNote, SettingRow, SettingField, SelectDropdown, ToggleSwitch, SectionTitle, AppTextInput,
} from '../components';
import { TAG_SETS } from '../hooks/useSettingsNav';
import { isComposingKey } from '../../../utils/imeKeys';
import { BackgroundStylePicker, DirectionGrid, PaletteSwatchGrid } from '../../../components/capture/PalettePicker';
import type { CaptureDirection } from '../../../../../shared/capturePalettes';
import { CardStyleSample } from '../../../components/capture/CardStyleSample';
import { MarginSlider } from '../../../components/capture/MarginSlider';
import { CardOpacitySlider } from '../../../components/capture/CardOpacitySlider';
import { CAPTURE_WIDTHS, captureWidthLabelKey } from '../../../../../shared/types';
import type { CardLayout, QuickExportFormat } from '../../../../../shared/types';
import type { useQuickExportRecorder } from '../hooks/useQuickExportRecorder';
import type { useExportPreferences } from '../hooks/useExportPreferences';
import type { useShareSettings } from '../hooks/useShareSettings';

type QuickExportRecorder = ReturnType<typeof useQuickExportRecorder>;
type ExportPreferences = ReturnType<typeof useExportPreferences>;
type ShareSettings = ReturnType<typeof useShareSettings>;

const CAPTURE_FORMATS = [
  { value: 'png', label: 'PNG' },
  { value: 'webp', label: 'WEBP' },
  { value: 'pdf', label: 'PDF' },
];

interface Props {
  quickExport: QuickExportRecorder;
  preferences: ExportPreferences;
  share: ShareSettings;
  t: (key: string) => string;
  showSection: (tags: readonly string[], category: 'export') => boolean;
  sectionGap: number;
}

const QUICK_EXPORT_SHORTCUT = shortcutById('global.quickExport');

export const QuickExportShortcutRow: React.FC<{ quickExport: QuickExportRecorder; t: (key: string) => string }> = ({
  quickExport, t,
}) => {
  const recorder = useShortcutRecorder((combo) => { void quickExport.commitCombo(combo); });
  const label = t('settings.quickExport.shortcut');
  return (
    <Box>
      <SettingRow
        label={label}
        control={(
          <ShortcutRecorderControl
            def={QUICK_EXPORT_SHORTCUT}
            label={label}
            combos={quickExport.currentHotkey ? [quickExport.currentHotkey] : []}
            modified={quickExport.modified}
            recorder={recorder}
            t={t}
            onStartRecording={quickExport.clearStatus}
            onReset={() => { void quickExport.restoreDefault(); }}
          />
        )}
      />
      <ShortcutNoteLine note={shortcutNote(recorder, quickExport.message, t)} />
    </Box>
  );
};

export const ExportSection: React.FC<Props> = ({
  quickExport, preferences, share, t, showSection, sectionGap,
}) => (
  <Box display={
    showSection(TAG_SETS.quickExport, 'export')
      || showSection(TAG_SETS.cardStyle, 'export')
      || showSection(TAG_SETS.shareLink, 'export')
      ? 'block' : 'none'
  }>
    <SectionCard style={{ marginBottom: sectionGap, display: showSection(TAG_SETS.quickExport, 'export') ? 'block' : 'none' }}>
      <SectionTitle icon={<Sparkles size={15} />} label={t('settings.quickExport.title')} />
      <SectionNote>{t('settings.quickExport.hint')}</SectionNote>
      <Stack gap={14}>
        <AtComputer as="nothing"><QuickExportShortcutRow quickExport={quickExport} t={t} /></AtComputer>
        <SettingRow
          label={t('settings.quickExport.format')}
          hint={t('settings.quickExport.format.hint')}
          control={(
            <AtComputer>
              <SelectDropdown
                aria-label={t('settings.quickExport.format')}
                value={quickExport.format}
                onChange={(value) => { void quickExport.setFormat(value as QuickExportFormat); }}
                options={[...CAPTURE_FORMATS, { value: 'text', label: t('settings.quickExport.format.text') }]}
                w={130}
              />
            </AtComputer>
          )}
        />
        <Box display={quickExport.format === 'text' ? 'none' : 'block'}>
          <SettingRow
            label={t('settings.quickExport.zip')}
            hint={t('settings.quickExport.zip.hint')}
            control={(
              <AtComputer>
                <ToggleSwitch
                  aria-label={t('settings.quickExport.zip')}
                  checked={quickExport.zip}
                  onChange={(e) => { void quickExport.setZip(e.currentTarget.checked); }}
                />
              </AtComputer>
            )}
          />
        </Box>
      </Stack>
    </SectionCard>

    <SectionCard style={{ marginBottom: sectionGap, display: showSection(TAG_SETS.cardStyle, 'export') ? 'block' : 'none' }}>
      <SectionTitle icon={<Palette size={15} />} label={t('settings.cardStyle.title')} />
      <SectionNote>{t('settings.cardStyle.hint')}</SectionNote>
      <Stack gap={14}>
        {}
        <SettingField label={t('capture.preview')}>
          <CardStyleSample
            palette={preferences.palette}
            backgroundStyle={preferences.backgroundStyle}
            direction={preferences.direction}
            cardLayout={preferences.cardLayout}
            width={preferences.width}
            margin={preferences.margin}
            cardOpacity={preferences.cardOpacity}
            hiDpi={preferences.hiDpi}
            t={t}
          />
        </SettingField>
        <SettingField label={t('common.background')}>
          <Stack gap={10}>
            <BackgroundStylePicker
              value={preferences.backgroundStyle}
              onChange={preferences.setBackgroundStyle}
              t={t}
            />
            <PaletteSwatchGrid
              value={preferences.palette}
              onChange={preferences.setPalette}
              style={preferences.backgroundStyle}
              direction={preferences.direction as CaptureDirection}
              t={t}
            />
          </Stack>
        </SettingField>
        {preferences.backgroundStyle === 'gradient' && (
          <SettingField label={t('capture.direction')}>
            <DirectionGrid value={preferences.direction} onChange={preferences.setDirection} t={t} />
          </SettingField>
        )}
        <SettingRow
          label={t('capture.layout')}
          control={(
            <SelectDropdown
              aria-label={t('capture.layout')}
              value={preferences.cardLayout}
              onChange={(value) => preferences.setCardLayout(value as CardLayout)}
              options={[
                { value: 'document', label: t('capture.layout.document') },
                { value: 'bubble', label: t('capture.layout.bubble') },
              ]}
              w={150}
            />
          )}
        />
        <SettingRow
          label={t('capture.size')}
          control={(
            <SelectDropdown
              aria-label={t('capture.size')}
              value={String(preferences.width)}
              onChange={(value) => preferences.setWidth(Number(value))}
              options={CAPTURE_WIDTHS.map((w) => ({ value: String(w), label: `${t(captureWidthLabelKey(w))} · ${w}px` }))}
              w={130}
            />
          )}
        />
        <SettingRow
          label={t('capture.margin')}
          hint={t('capture.margin.desc')}
          control={(
            <MarginSlider
              value={preferences.margin}
              onChange={preferences.setMargin}
              label={t('capture.margin')}
              w={170}
            />
          )}
        />
        <SettingRow
          label={t('capture.cardOpacity')}
          hint={t('capture.cardOpacity.desc')}
          control={(
            <CardOpacitySlider
              value={preferences.cardOpacity}
              onChange={preferences.setCardOpacity}
              label={t('capture.cardOpacity')}
              w={170}
            />
          )}
        />
        <SettingRow
          label={t('capture.hiDpi')}
          hint={t('capture.hiDpi.desc')}
          control={<ToggleSwitch aria-label={t('capture.hiDpi')} checked={preferences.hiDpi} onChange={(e) => preferences.setHiDpi(e.currentTarget.checked)} />}
        />
      </Stack>
    </SectionCard>

    <SectionCard style={{ marginBottom: sectionGap, display: showSection(TAG_SETS.shareLink, 'export') ? 'block' : 'none' }}>
      <SectionTitle icon={<Link2 size={15} />} label={t('settings.share.title')} />
      <SettingField label={t('settings.share.instance')} hint={t('settings.share.instanceHint')}>
        <AppTextInput
          value={share.draft}
          mono
          onChange={(event) => share.setDraft(event.currentTarget.value)}
          onBlur={share.commitInstanceUrl}
          onKeyDown={(event) => { if (event.key === 'Enter' && !isComposingKey(event.nativeEvent)) event.currentTarget.blur(); }}
          spellCheck={false}
        />
      </SettingField>
    </SectionCard>
  </Box>
);
