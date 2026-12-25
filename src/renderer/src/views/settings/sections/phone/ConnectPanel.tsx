import React, { useEffect, useId, useRef } from 'react';
import { Box, Group, Stack, Text } from '@mantine/core';
import { AppButton } from '../../../../components/AppButton';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import type { YobiApiSnapshot, YobiConnectRequest, YobiConnectResult } from '../../../../../../shared/yobiApi';
import { StatusLine } from '../../components';
import { ExternalLink } from '../lineLinks';
import { HomeNetworkChoice, TAILSCALE_URL } from './HomeNetworkChoice';
import { PairingSteps } from './PairingSteps';
import { Plain } from './parts';

interface Props {
  result: YobiConnectResult;
  settings: YobiApiSnapshot;
  person?: string;
  busy: boolean;
  onConnect: (request: YobiConnectRequest) => void;
  onRenew: () => void;
  onClose: () => void;
  t: (key: string) => string;
}

export const ConnectPanel: React.FC<Props> = ({ result, settings, person, busy, onConnect, onRenew, onClose, t }) => {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => panelRef.current?.focus({ preventScroll: true }), [result]);

  const { paired } = settings;
  const connected = result.state === 'ready' && paired?.pairing === result.pairing.id ? paired.name : null;

  const body = (): React.ReactNode => {
    if (connected !== null) {
      return (
        <>
          <StatusLine tone="success">{fillTemplate(t('settings.phone.paired'), { name: connected })}</StatusLine>
          <Plain strong>{t(person ? 'settings.people.paired' : 'settings.phone.paired.next')}</Plain>
        </>
      );
    }
    switch (result.state) {
      case 'ready':
        return (
          <PairingSteps
            pairing={result.pairing}
            spent={settings.spentPairing === result.pairing.id}
            network={settings.hostKind}
            person={person}
            busy={busy}
            onRenew={onRenew}
            t={t}
          />
        );
      case 'askLan':
        return <HomeNetworkChoice addresses={result.addresses} person={person} busy={busy} onConnect={onConnect} t={t} />;
      case 'noNetwork':
        return (
          <>
            <StatusLine tone="warning">{t('settings.phone.noNetwork')}</StatusLine>
            <Plain strong>{t('settings.phone.noNetwork.wifi')}</Plain>
            <Box>
              <Plain strong>{t('settings.phone.noNetwork.tailscale')}</Plain>
              <ExternalLink url={TAILSCALE_URL} label={t('settings.phone.tailscaleSite')} />
            </Box>
          </>
        );
      case 'error':
        return <StatusLine tone="error">{result.message}</StatusLine>;
    }
  };

  const retry = result.state === 'noNetwork' || result.state === 'error';
  const cutsOff = (result.state === 'ready' || result.state === 'askLan') && result.cutsOff && connected === null;
  return (
    <Stack
      ref={panelRef}
      gap={12}
      p={12}
      role="group"
      aria-labelledby={titleId}
      tabIndex={-1}
      style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: 'var(--radius-sm)', outline: 'none' }}
    >
      <Text id={titleId} fz="var(--font-size-md)" fw={600} c="var(--mantine-color-default-color)">{t('settings.phone.connect')}</Text>
      {cutsOff && <StatusLine tone="warning">{t('settings.phone.cutsOff')}</StatusLine>}
      {body()}
      <Group gap={8}>
        {retry && <AppButton variant="default" loading={busy} onClick={onRenew}>{t('settings.phone.retry')}</AppButton>}
        <AppButton variant="default" onClick={onClose}>{t(connected === null ? 'dialog.cancel' : 'settings.api.key.done')}</AppButton>
      </Group>
    </Stack>
  );
};
