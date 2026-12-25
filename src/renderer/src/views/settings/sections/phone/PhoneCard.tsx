import React, { useRef } from 'react';
import { Box, Stack } from '@mantine/core';
import { MonitorSmartphone } from 'lucide-react';
import { AppButton } from '../../../../components/AppButton';
import type { YobiApiStatus } from '../../../../../../shared/yobiApi';
import { SettingDivider, SettingField, SettingRow, StatusLine, ToggleSwitch } from '../../components';
import type { YobiApiSettings } from '../../hooks/useYobiApiSettings';
import { BotStatusLight } from '../BotConnection';
import { ConnectPanel } from './ConnectPanel';
import { LoginSetting } from './LoginSetting';
import { CardHeader, CopyLine, Plain } from './parts';

interface Props {
  api: YobiApiSettings;
  t: (key: string) => string;
}

const LIGHT = { off: 'idle', running: 'running', reconnecting: 'reconnecting', error: 'error' } as const satisfies Record<YobiApiStatus, string>;

export const PhoneCard: React.FC<Props> = ({ api, t }) => {
  const { settings } = api;
  const connectRef = useRef<HTMLButtonElement>(null);
  const enabled = settings?.enabled ?? false;
  const hostKind = settings?.hostKind;
  const shownPanel = api.panelPerson === undefined ? api.panel : null;

  const close = (): void => {
    api.closePanel();
    requestAnimationFrame(() => connectRef.current?.focus());
  };

  return (
    <>
      <CardHeader
        icon={MonitorSmartphone}
        title={t('settings.phone.title')}
        right={<BotStatusLight status={LIGHT[settings?.status ?? 'off']} enabled={enabled} runningLabel={t('settings.phone.status.on')} t={t} />}
      />
      <Stack gap={12} mt={10}>
        <Plain>{t('settings.phone.lead')}</Plain>
        {settings && shownPanel ? (
          <ConnectPanel
            result={shownPanel}
            settings={settings}
            busy={api.busy}
            onConnect={(request) => { void api.connect(request); }}
            onRenew={() => { void api.reconnect(); }}
            onClose={close}
            t={t}
          />
        ) : (
          <Box>
            <AppButton
              ref={connectRef}
              variant="filled"
              leftSection={<MonitorSmartphone size={14} />}
              loading={api.busy}
              onClick={() => { void api.connect({}); }}
            >
              {t('settings.phone.connect')}
            </AppButton>
          </Box>
        )}
      </Stack>

      <SettingDivider my={16} />
      <Stack gap={12}>
        <SettingRow
          label={t('settings.api.enabled')}
          hint={t('settings.api.enabled.hint')}
          control={(
            <ToggleSwitch
              aria-label={t('settings.api.enabled')}
              checked={enabled}
              onChange={() => { void api.setEnabled(!enabled); }}
            />
          )}
        />
        {}
        {enabled && settings?.error && !shownPanel && <StatusLine tone={settings.status === 'reconnecting' ? 'warning' : 'error'}>{settings.error}</StatusLine>}
        {enabled && settings && !settings.homeUrl && settings.status === 'running' && <Plain>{t('settings.phone.computerOnly')}</Plain>}
      </Stack>

      {enabled && settings?.homeUrl && (
        <>
          <SettingDivider my={16} />
          <SettingField label={t('settings.phone.address')}>
            <CopyLine value={settings.homeUrl} t={t} />
            <Plain>{t('settings.phone.address.hint')}</Plain>
            {(hostKind === 'tailscale' || hostKind === 'lan') && <Plain>{t(`settings.phone.address.${hostKind}`)}</Plain>}
          </SettingField>
        </>
      )}

      {enabled && settings && (
        <>
          <SettingDivider my={16} />
          <LoginSetting api={api} settings={settings} t={t} />
        </>
      )}
    </>
  );
};
