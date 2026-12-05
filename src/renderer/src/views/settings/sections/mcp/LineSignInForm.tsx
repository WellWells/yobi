import React, { useEffect, useRef, useState } from 'react';
import { Box, Group, Image, Stack, Text } from '@mantine/core';
import { Mail, QrCode } from 'lucide-react';
import QRCode from 'qrcode';
import { AppButton } from '../../../../components/AppButton';
import { AppPasswordInput } from '../../../../components/AppPasswordInput';
import { AppTextInput } from '../../../../components/AppTextInput';
import { StatusLine } from '../../../../components/StatusLine';
import { lineAccountsApi } from '../../../../api/electronApi';
import { announce } from '../../../../store/announcerStore';
import type { LineLoginResult, LineLoginStart } from '../../../../../../shared/types';

const QR_RENEWALS = 3;

const WAITING: ReadonlySet<string> = new Set(['starting', 'qr', 'pin']);

type Step = { step: 'password' } | { step: 'qr'; url: string } | { step: 'pin'; pin: string };

interface Props {
  onClose: () => void;
  onDone: () => void;
  t: (key: string) => string;
}

async function qrImage(url: string): Promise<string> {
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const LineSignInForm: React.FC<Props> = ({ onClose, onDone, t }) => {
  const [view, setView] = useState<Step>({ step: 'password' });
  const [pending, setPending] = useState<LineLoginStart['method'] | null>(null);
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [qrSrc, setQrSrc] = useState('');
  const run = useRef(0);
  const session = useRef<string | null>(null);

  const stop = (): void => {
    run.current += 1;
    const open = session.current;
    session.current = null;
    if (open) void lineAccountsApi.loginCancel(open);
  };
  useEffect(() => stop, []);

  const qrUrl = view.step === 'qr' ? view.url : '';
  useEffect(() => {
    if (!qrUrl) return;
    let live = true;
    void qrImage(qrUrl).then((src) => { if (live) setQrSrc(src); }, () => undefined);
    return () => { live = false; };
  }, [qrUrl]);

  const pin = view.step === 'pin' ? view.pin : '';
  useEffect(() => {
    if (pin) announce(`${t('settings.lineAccounts.login.pinHint')} ${pin.split('').join(' ')}`);
  }, [pin, t]);

  const backToForm = (why: string): void => {
    session.current = null;
    setPending(null);
    setMessage(why);
    setView({ step: 'password' });
  };

  const follow = async (start: LineLoginStart): Promise<void> => {
    stop();
    const token = run.current;
    setMessage('');
    setPending(start.method);
    let renewals = 0;
    let reply: LineLoginResult = await lineAccountsApi.loginStart(start);
    while (run.current === token) {
      session.current = reply.session ?? null;
      const state = reply.state ?? '';
      if (!reply.ok || state === 'failed' || state === 'cancelled' || (!reply.session && state !== 'done')) {
        backToForm(reply.message || t('settings.lineAccounts.login.failed'));
        return;
      }
      if (state === 'expired') {
        if (start.method !== 'qr' || renewals >= QR_RENEWALS) {
          backToForm(t('settings.lineAccounts.login.expired'));
          return;
        }
        renewals += 1;
        reply = await lineAccountsApi.loginStart(start);
        continue;
      }
      if (state === 'done' || state === 'syncing') {
        session.current = null;
        onDone();
        return;
      }
      if (!WAITING.has(state)) {
        stop();
        backToForm(t('settings.lineAccounts.login.failed'));
        return;
      }
      if (state === 'qr' && reply.qrUrl) {
        setPending(null);
        setView({ step: 'qr', url: reply.qrUrl });
      } else if (state === 'pin' && reply.pin) {
        setPending(null);
        setView({ step: 'pin', pin: reply.pin });
      }
      reply = await lineAccountsApi.loginPoll(reply.session ?? '');
    }
    if (reply.session && reply.state !== 'done') void lineAccountsApi.loginCancel(reply.session);
  };

  const submitPassword = (): void => {
    const start: LineLoginStart = { method: 'password', email: email.trim(), password };
    setPassword('');
    void follow(start);
  };

  const toPassword = (): void => {
    stop();
    backToForm('');
  };

  const cancel = (): void => {
    stop();
    onClose();
  };

  return (
    <Stack
      gap={8}
      p={12}
      style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: 'var(--mantine-radius-sm)' }}
    >
      <Text fz="xs" c="dimmed" lh={1.5}>{t('settings.lineAccounts.login.warning')}</Text>
      {view.step === 'password' && (
        <>
          <AppTextInput type="email" autoComplete="off" label={t('settings.lineAccounts.login.email')} value={email} onChange={(e) => setEmail(e.currentTarget.value)} size="sm" tone="body" />
          <AppPasswordInput autoComplete="off" label={t('settings.lineAccounts.login.passwordField')} value={password} onChange={(e) => setPassword(e.currentTarget.value)} size="sm" tone="body" />
        </>
      )}
      {view.step === 'qr' && (
        <Group gap={12} wrap="nowrap" align="center">
          {qrSrc && (
            <Box p={6} bg="#fff" style={{ borderRadius: 'var(--mantine-radius-sm)', flexShrink: 0 }}>
              <Image src={qrSrc} w={140} h={140} alt={t('settings.lineAccounts.login.qrAlt')} />
            </Box>
          )}
          <Text fz="var(--font-size-sm)" lh={1.6}>{t('settings.lineAccounts.login.qrHint')}</Text>
        </Group>
      )}
      {view.step === 'pin' && (
        <Stack gap={2}>
          <Text fz="var(--font-size-sm)" lh={1.6}>{t('settings.lineAccounts.login.pinHint')}</Text>
          <Text fz={28} fw={700} ff="monospace" style={{ letterSpacing: '0.2em' }}>{view.pin}</Text>
        </Stack>
      )}
      {message && <StatusLine tone="error">{message}</StatusLine>}
      <Group justify="space-between" gap={8} wrap="nowrap">
        {view.step === 'password' && (
          <AppButton size="compact-xs" variant="subtle" leftSection={<QrCode size={12} />} loading={pending === 'qr'} disabled={pending === 'password'} onClick={() => { void follow({ method: 'qr' }); }}>
            {t('settings.lineAccounts.login.qr')}
          </AppButton>
        )}
        {view.step === 'qr' && (
          <AppButton size="compact-xs" variant="subtle" leftSection={<Mail size={12} />} onClick={toPassword}>
            {t('settings.lineAccounts.login.password')}
          </AppButton>
        )}
        {view.step === 'pin' && <Box />}
        <Group gap={8} wrap="nowrap">
          <AppButton variant="default" size="xs" onClick={cancel}>{t('settings.lineAccounts.cancel')}</AppButton>
          {view.step === 'password' && (
            <AppButton size="xs" loading={pending === 'password'} disabled={pending === 'qr' || !email.trim() || !password} onClick={submitPassword}>
              {t('settings.lineAccounts.login.submit')}
            </AppButton>
          )}
        </Group>
      </Group>
    </Stack>
  );
};
