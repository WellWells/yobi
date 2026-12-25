import React, { useEffect, useState } from 'react';
import { Box, Group, Image, Stack, Text } from '@mantine/core';
import { AppButton } from '../../../../components/AppButton';
import { qrImage } from '../../../../utils/qrImage';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import type { YobiApiAddress, YobiPairing } from '../../../../../../shared/yobiApi';
import { StatusLine } from '../../components';
import { StepBox } from '../LineWebhookGuide';
import { CopyButton, Plain } from './parts';
import { spacedCode } from './phoneSettingsView';

interface Props {
  pairing: YobiPairing;
  spent: boolean;
  network?: YobiApiAddress['kind'];
  person?: string;
  busy: boolean;
  onRenew: () => void;
  t: (key: string) => string;
}

function useExpired(expiresAt: string): boolean {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const left = Date.parse(expiresAt) - Date.now();
    setExpired(left <= 0);
    if (left <= 0) return undefined;
    const timer = setTimeout(() => setExpired(true), left);
    return () => clearTimeout(timer);
  }, [expiresAt]);
  return expired;
}

function useQr(text: string): string {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let live = true;
    setSrc('');
    void qrImage(text).then((image) => { if (live) setSrc(image); }, () => undefined);
    return () => { live = false; };
  }, [text]);
  return src;
}

export const PairingSteps: React.FC<Props> = ({ pairing, spent, network, person, busy, onRenew, t }) => {
  const qrSrc = useQr(pairing.url);
  const expired = useExpired(pairing.expiresAt);

  if (expired) {
    return (
      <Stack gap={10} align="flex-start">
        <StatusLine tone="warning">{t('settings.phone.pair.expired')}</StatusLine>
        <AppButton variant="default" loading={busy} onClick={onRenew}>{t('settings.phone.pair.renew')}</AppButton>
      </Stack>
    );
  }

  const tailscale = network === 'tailscale';
  return (
    <Stack gap={10}>
      <StepBox step={1} label={t(tailscale ? 'settings.phone.pair.tailscale' : 'settings.phone.pair.wifi')}>
        {}
        <Plain>{t(!tailscale ? 'settings.phone.pair.wifi.hint' : person ? 'settings.people.tailscale' : 'settings.phone.pair.tailscale.hint')}</Plain>
      </StepBox>
      <StepBox step={2} label={t('settings.phone.pair.scan')}>
        <Group align="flex-start" gap={16}>
          <Box p={6} bg="white" mih={180} miw={180} style={{ borderRadius: 'var(--radius-sm)', flexShrink: 0 }}>
            {qrSrc && <Image src={qrSrc} w={168} h={168} alt={t('settings.phone.pair.qrAlt')} />}
          </Box>
          <Stack gap={8} style={{ flex: '1 1 240px', minWidth: 0 }}>
            <Plain strong>{t('settings.phone.pair.scan.hint')}</Plain>
            <Plain strong>{t('settings.phone.pair.link')}</Plain>
            <Group>
              <CopyButton text={pairing.linkUrl} label={t('settings.phone.pair.copyLink')} />
            </Group>
            {spent ? <StatusLine tone="warning">{t('settings.phone.pair.spent')}</StatusLine> : (
              <>
                {}
                <Plain strong>{t('settings.phone.pair.type')}</Plain>
                <Text fz="var(--font-size-sm)" ff="var(--font-mono)" c="var(--mantine-color-default-color)" lh={1.6} style={{ overflowWrap: 'anywhere' }}>{pairing.homeUrl}</Text>
                <Plain strong>{t('settings.phone.pair.code')}</Plain>
                <Text fz="var(--font-size-3xl)" fw={700} ff="var(--font-mono)" lh={1.2} c="var(--mantine-color-default-color)">
                  {spacedCode(pairing.code)}
                </Text>
              </>
            )}
          </Stack>
        </Group>
      </StepBox>
      <Plain strong>{person ? fillTemplate(t('settings.people.pair'), { name: person }) : t('settings.phone.pair.full')}</Plain>
      <Plain>{t('settings.phone.pair.trouble')}</Plain>
      <Group>
        <AppButton variant="subtle" size="compact-sm" ml={-8} loading={busy} onClick={onRenew}>{t('settings.phone.pair.renew')}</AppButton>
      </Group>
    </Stack>
  );
};
