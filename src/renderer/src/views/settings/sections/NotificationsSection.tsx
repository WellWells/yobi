import React from 'react';
import { Box, Stack } from '@mantine/core';
import { settingsApi } from '../../../api/electronApi';
import { AppButton } from '../../../components/AppButton';
import { computerPlatform } from '../../../utils/computerPlatform';
import { SearchSection } from '../FreezeWhileHidden';
import { AtComputer, SectionCard, SettingRow, StatusLine, ToggleSwitch, SettingDivider } from '../components';
import { TAG_SETS } from '../hooks/useSettingsNav';
import type { useSystemSettings } from '../hooks/useSystemSettings';

type SystemSettings = ReturnType<typeof useSystemSettings>;
type NotifyEvent = keyof SystemSettings['notifyEvents'];

const EVENTS: readonly NotifyEvent[] = ['chatComplete', 'chatFailure', 'flowSuccess', 'flowFailure', 'botRequests'];

interface Props {
  system: SystemSettings;
  t: (key: string) => string;
  showSection: (tags: readonly string[], category: 'notifications') => boolean;
  sectionGap: number;
}

export const NotificationsSection: React.FC<Props> = ({ system, t, showSection, sectionGap }) => {
  const enabled = system.notifyOnComplete;

  return (
    <SearchSection shown={showSection(TAG_SETS.notify, 'notifications')}>
      <SectionCard style={{ marginBottom: sectionGap }}>
        <Stack gap={14}>
          <SettingRow
            label={t('settings.notifications.master')}
            hint={t('settings.notifications.master.hint')}
            control={<ToggleSwitch aria-label={t('settings.notifications.master')} checked={enabled} onChange={() => { void system.handleToggleNotification(); }} />}
          />
          {enabled && system.notifyRefused && (
            <Stack gap={8} align="flex-start">
              <StatusLine tone="warning">{t('settings.notifications.refused')}</StatusLine>
              {computerPlatform !== 'linux' && (
                <AtComputer as="nothing">
                  <AppButton variant="default" onClick={() => { void settingsApi.openNotifySystemSettings(); }}>{t('settings.notifications.refused.open')}</AppButton>
                </AtComputer>
              )}
            </Stack>
          )}
          <SettingDivider />
          <Box style={{ opacity: enabled ? 1 : 0.45, pointerEvents: enabled ? 'auto' : 'none' }}>
            <Stack gap={14}>
              {EVENTS.map((event) => (
                <SettingRow
                  key={event}
                  label={t(`settings.notifications.${event}`)}
                  hint={t(`settings.notifications.${event}.hint`)}
                  control={(
                    <ToggleSwitch
                      aria-label={t(`settings.notifications.${event}`)}
                      checked={enabled && system.notifyEvents[event]}
                      disabled={!enabled}
                      onChange={() => { void system.handleToggleNotifyEvent(event); }}
                    />
                  )}
                />
              ))}
            </Stack>
          </Box>
        </Stack>
      </SectionCard>
    </SearchSection>
  );
};
