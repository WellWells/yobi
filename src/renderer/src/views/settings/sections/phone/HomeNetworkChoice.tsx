import React, { useState } from 'react';
import { Box, Stack } from '@mantine/core';
import { AppButton } from '../../../../components/AppButton';
import type { YobiConnectRequest, YobiHomeAddress } from '../../../../../../shared/yobiApi';
import { SelectDropdown, SettingRow, StatusLine } from '../../components';
import { ExternalLink } from '../lineLinks';
import { Plain } from './parts';

export const TAILSCALE_URL = 'https://tailscale.com/download';

interface Props {
  addresses: YobiHomeAddress[];
  person?: string;
  busy: boolean;
  onConnect: (request: YobiConnectRequest) => void;
  t: (key: string) => string;
}

export const HomeNetworkChoice: React.FC<Props> = ({ addresses, person, busy, onConnect, t }) => {
  const [picked, setPicked] = useState('');
  const address = (addresses.find((one) => one.address === picked) ?? addresses[0])?.address ?? '';

  return (
    <Stack gap={10}>
      <Plain strong>{t(person ? 'settings.people.lanLead' : 'settings.phone.lan.lead')}</Plain>
      <StatusLine tone="warning">{t('settings.phone.lan.risk')}</StatusLine>
      {addresses.length > 1 && (
        <SettingRow
          sub
          label={t('settings.phone.lan.address')}
          hint={t('settings.phone.lan.address.hint')}
          control={(
            <Box w={260}>
              <SelectDropdown
                aria-label={t('settings.phone.lan.address')}
                value={address}
                options={addresses.map((one) => ({ value: one.address, label: `${one.name} · ${one.address}` }))}
                onChange={setPicked}
                disabled={busy}
              />
            </Box>
          )}
        />
      )}
      <Box>
        <AppButton variant="filled" loading={busy} onClick={() => onConnect({ lan: { address } })}>{t('settings.phone.lan.pick')}</AppButton>
      </Box>
      <Box>
        <Plain>{t('settings.phone.lan.tailscale')}</Plain>
        <ExternalLink url={TAILSCALE_URL} label={t('settings.phone.tailscaleSite')} />
      </Box>
    </Stack>
  );
};
