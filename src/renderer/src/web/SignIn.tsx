import React, { useId, useRef, useState } from 'react';
import { Alert, Box, Image, List, Loader, Stack, Text, Title } from '@mantine/core';
import { LOGIN_NAME_MAX, PAIR_CODE_LENGTH, PASSWORD_MAX } from '../../../shared/yobiApi';
import icon from '../assets/webIcon.png';
import { AppButton } from '../components/AppButton';
import { AppPasswordInput } from '../components/AppPasswordInput';
import { AppTextInput } from '../components/AppTextInput';
import { useI18nStore } from '../store/i18nStore';
import { ConnectionHelp } from './ConnectionHelp';
import { JoinRequest } from './JoinRequest';
import { answerLink, signIn, useWebSession } from './webSession';

const TITLES = { code: 'web.signIn.title', link: 'web.signIn.link.title', again: 'web.signIn.link.again.title' } as const;
const LEADS = { code: 'web.signIn.lead', link: 'web.signIn.link.lead', again: 'web.signIn.link.again.lead' } as const;

const CODE_STYLES = {
  input: { height: 60, fontSize: '1.75rem', textAlign: 'center', letterSpacing: '0.25em', fontVariantNumeric: 'tabular-nums' },
  label: { fontSize: 'var(--font-size-md)' },
} as const;

const STEPS = ['web.signIn.step.open', 'web.signIn.step.connect', 'web.signIn.step.code'] as const;

export function digitsOf(text: string): string {
  return text.normalize('NFKC').replace(/\D/g, '').slice(0, PAIR_CODE_LENGTH);
}

function CodeField(): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  const take = (text: string): void => {
    const digits = digitsOf(text);
    setCode(digits);
    if (digits.length < PAIR_CODE_LENGTH || busy) return;
    setBusy(true);
    void signIn({ code: digits }).finally(() => {
      setBusy(false);
      setCode('');
      field.current?.focus();
    });
  };

  return (
    <AppTextInput
      ref={field}
      size="md"
      styles={CODE_STYLES}
      label={t('web.signIn.code')}
      value={code}
      onChange={(event) => take(event.currentTarget.value)}
      readOnly={busy}
      rightSection={busy ? <Loader size={18} aria-label={t('web.signIn.busy')} /> : null}
      inputMode="numeric"
      autoComplete="one-time-code"
      enterKeyHint="go"
    />
  );
}

function AccountForm(): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const id = useId();

  const submit = (event: React.FormEvent): void => {
    event.preventDefault();
    if (busy || !name.trim() || !password) return;
    setBusy(true);
    void signIn({ name, password }).finally(() => {
      setBusy(false);
      passwordRef.current?.select();
    });
  };

  return (
    <form onSubmit={submit}>
      <Stack gap={14}>
        <AppTextInput
          size="md"
          id={`${id}-name`}
          name="username"
          label={t('web.signIn.account')}
          value={name}
          maxLength={LOGIN_NAME_MAX}
          onChange={(event) => setName(event.currentTarget.value)}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
        />
        <AppPasswordInput
          ref={passwordRef}
          size="md"
          id={`${id}-password`}
          name="password"
          label={t('web.signIn.password')}
          value={password}
          maxLength={PASSWORD_MAX}
          onChange={(event) => setPassword(event.currentTarget.value)}
          autoComplete="current-password"
          enterKeyHint="go"
        />
        <AppButton type="submit" size="md" loading={busy} disabled={!name.trim() || !password}>{t('web.signIn.enter')}</AppButton>
      </Stack>
    </form>
  );
}

function LinkAnswers({ again }: { again: boolean }): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null);
  const answer = (connectIt: boolean): void => {
    setBusy(connectIt ? 'yes' : 'no');
    void answerLink(connectIt).finally(() => setBusy(null));
  };
  return (
    <Stack gap={12}>
      {again && (
        <AppButton size="md" loading={busy === 'no'} disabled={busy !== null} onClick={() => answer(false)}>{t('web.signIn.link.open')}</AppButton>
      )}
      <AppButton size="md" variant={again ? 'default' : 'filled'} loading={busy === 'yes'} disabled={busy !== null} onClick={() => answer(true)}>
        {t(again ? 'web.signIn.link.replace' : 'web.signIn.link.connect')}
      </AppButton>
    </Stack>
  );
}

export function SignIn({ hasLogin, joinable, onRetry }: { hasLogin: boolean; joinable: boolean; onRetry: () => Promise<void> }): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const { problem, link, phase, session } = useWebSession();
  const [byCode, setByCode] = useState(!hasLogin);
  const asks = phase !== 'confirm' ? 'code' : session ? 'again' : 'link';

  return (
    <Box component="main" h="var(--app-height, 100dvh)" top="var(--app-page-top, 0)" pos="relative" bg="var(--mantine-color-body)" style={{ overflowY: 'auto' }}>
      <Stack gap={24} px={24} pt="calc(40px + var(--safe-top, 0px))" pb="calc(40px + var(--safe-bottom, 0px))" maw={440} mx="auto">
        <Stack gap={14}>
          <Image src={icon} alt="" w={64} h={64} radius={14} />
          <Title order={1} fz="var(--font-size-display)">{t(TITLES[asks])}</Title>
          <Text c="var(--text-secondary)">{t(LEADS[asks])}</Text>
        </Stack>
        {link !== 'on' && <ConnectionHelp onRetry={onRetry} />}
        {phase === 'confirm' && <LinkAnswers again={asks === 'again'} />}
        {phase === 'signIn' && (
          <>
            {problem && (
              <Alert color="var(--mantine-color-error)" variant="light" role="alert">{t(`web.signIn.problem.${problem}`)}</Alert>
            )}
            {byCode ? (
              <>
                <List type="ordered" spacing={10} fz="var(--font-size-md)">
                  {STEPS.map((step) => <List.Item key={step}>{t(step)}</List.Item>)}
                </List>
                <CodeField />
              </>
            ) : <AccountForm />}
            {hasLogin && (
              <AppButton
                variant="subtle"
                onClick={() => {
                  useWebSession.setState({ problem: null });
                  setByCode(!byCode);
                }}
              >
                {t(byCode ? 'web.signIn.byAccount' : 'web.signIn.byCode')}
              </AppButton>
            )}
            {joinable && <JoinRequest />}
          </>
        )}
      </Stack>
    </Box>
  );
}
