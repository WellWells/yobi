import React from 'react';
import { Anchor, Box, Stack } from '@mantine/core';
import { AppWindow } from 'lucide-react';
import {
  AtComputer, SectionCard, SettingRow, FitSelectDropdown, ToggleSwitch,
  SectionTitle,
} from '../components';
import { TAG_SETS } from '../hooks/useSettingsNav';
import type { useSystemSettings } from '../hooks/useSystemSettings';
import { LANGUAGE_PACK_GUIDE_URL } from '../../../config/projectLinks';
import { computerPlatform } from '../../../utils/computerPlatform';
import { ExternalLink } from './lineLinks';
import { ExternalEditorSetting } from './ExternalEditorSetting';

type SystemSettings = ReturnType<typeof useSystemSettings>;

const isMac = computerPlatform === 'darwin';

interface Props {
  system: SystemSettings;
  t: (key: string) => string;
  locale: string;
  availableLocales: string[];
  onSetLocale: (locale: string) => Promise<void>;
  getLocaleLabel: (locale: string) => string;
  onOpenLanguagesFolder: () => Promise<void>;
  showSection: (tags: readonly string[], category: 'general') => boolean;
  sectionGap: number;
}

export const GeneralSection: React.FC<Props> = ({
  system, t, locale, availableLocales, onSetLocale, getLocaleLabel,
  onOpenLanguagesFolder, showSection, sectionGap,
}) => (
  <Box
    display={showSection(TAG_SETS.tray, 'general') || showSection(TAG_SETS.language, 'general')
      || showSection(TAG_SETS.editor, 'general') ? 'block' : 'none'}
  >

    <SectionCard style={{ marginBottom: sectionGap, display: showSection(TAG_SETS.tray, 'general') ? 'block' : 'none' }}>
      <SectionTitle icon={<AppWindow size={15} />} label={isMac ? t('settings.tray.title.mac') : t('settings.tray.title')} />
      <Stack gap={14}>
        <SettingRow
          label={isMac ? t('settings.tray.closeToTray.mac') : t('settings.tray.closeToTray')}
          hint={isMac ? t('settings.tray.closeToTray.hint.mac') : t('settings.tray.closeToTray.hint')}
          control={<ToggleSwitch aria-label={isMac ? t('settings.tray.closeToTray.mac') : t('settings.tray.closeToTray')} checked={system.closeToTray} onChange={() => { void system.handleToggleCloseToTray(); }} />}
        />
        <SettingRow
          label={t('settings.tray.launchAtStartup')}
          hint={t('settings.tray.launchAtStartup.hint')}
          control={<AtComputer><ToggleSwitch aria-label={t('settings.tray.launchAtStartup')} checked={system.launchAtStartup} onChange={() => { void system.handleToggleLaunchAtStartup(); }} /></AtComputer>}
        />
      </Stack>
    </SectionCard>

    <SectionCard style={{ marginBottom: sectionGap, display: showSection(TAG_SETS.language, 'general') ? 'block' : 'none' }}>
      <SettingRow
        label={t('settings.language')}
        hint={(
          <>
            {t('settings.language.customHint')}{' '}
            <ExternalLink url={LANGUAGE_PACK_GUIDE_URL} label={t('settings.language.guide')} />
            {}
            <AtComputer as="nothing">
              <Anchor
                component="button"
                type="button"
                fz="var(--font-size-sm)"
                ml="sm"
                onClick={() => { void onOpenLanguagesFolder(); }}
              >
                {t('settings.language.openFolder')}
              </Anchor>
            </AtComputer>
          </>
        )}
        control={(
          <FitSelectDropdown
            aria-label={t('settings.language')}
            value={locale}
            options={availableLocales.map((l) => ({ value: l, label: getLocaleLabel(l) }))}
            onChange={(nextLocale) => { void onSetLocale(nextLocale); }}
          />
        )}
      />
    </SectionCard>

    <ExternalEditorSetting t={t} visible={showSection(TAG_SETS.editor, 'general')} sectionGap={sectionGap} />

  </Box>
);
