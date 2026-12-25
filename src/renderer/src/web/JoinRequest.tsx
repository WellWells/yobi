import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Divider, Stack, Text } from '@mantine/core';
import { formatCardTime } from '../../../shared/captureCard';
import { fillTemplate } from '../../../shared/fillTemplate';
import { PERSON_NAME_MAX } from '../../../shared/people';
import type { WebJoin } from '../../../shared/webApp';
import { AppButton } from '../components/AppButton';
import { AppTextInput } from '../components/AppTextInput';
import { useI18nStore } from '../store/i18nStore';
import { Refused, post } from './webApi';
import { keep, readKept } from './webKept';
import { connect, noteFailure, useWebSession } from './webSession';

const NAME_KEY = 'yobi-web-join-name';
const LOOK_FIRST_MS = 3_000;
const LOOK_LAST_MS = 60_000;

type Standing = WebJoin | { state: 'off' } | null;

export function JoinRequest(): React.ReactElement | null {
  const t = useI18nStore((s) => s.t);
  const locale = useI18nStore((s) => s.locale);
  const [join, setJoin] = useState<Standing>(null);
  const [name, setName] = useState(() => readKept(NAME_KEY) ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<'wait' | 'full' | 'failed' | null>(null);

  const send = useCallback(async (body: { name?: string }): Promise<void> => {
    try {
      const next = await post<WebJoin>('join', body);
      useWebSession.setState({ link: 'on' });
      setProblem(null);
      setJoin(next);
      if (next.state === 'allowed') await connect();
    } catch (err: unknown) {
      if (noteFailure(err)) return;
      const code = err instanceof Refused ? err.code : '';
      if (code === 'not_found') setJoin({ state: 'off' });
      else setProblem(code === 'join_wait' ? 'wait' : code === 'join_full' ? 'full' : 'failed');
    }
  }, []);

  useEffect(() => { void send({}); }, [send]);

  const waiting = join?.state === 'waiting';
  useEffect(() => {
    if (!waiting) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pause = LOOK_FIRST_MS;
    let over = false;
    const later = (): void => {
      clearTimeout(timer);
      if (over || document.hidden) return;
      timer = setTimeout(() => { void send({}).finally(later); }, pause);
      pause = Math.min(pause * 1.5, LOOK_LAST_MS);
    };
    const back = (): void => {
      clearTimeout(timer);
      if (document.hidden) return;
      pause = LOOK_FIRST_MS;
      void send({}).finally(later);
    };
    later();
    document.addEventListener('visibilitychange', back);
    window.addEventListener('online', back);
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('online', back);
    };
  }, [waiting, send]);

  if (join === null || join.state === 'off') return null;

  const ask = (event: React.FormEvent): void => {
    event.preventDefault();
    const called = name.trim();
    if (!called || busy) return;
    keep(NAME_KEY, called);
    setBusy(true);
    void send({ name: called }).finally(() => setBusy(false));
  };

  return (
    <Stack gap={14}>
      <Divider label={t('web.join.or')} />
      {join.state === 'waiting' && (
        <>
          <Text>{fillTemplate(t('web.join.waiting'), { name: join.name })}</Text>
          <Text fz="1.75rem" fw={700} ff="var(--font-mono)" ta="center" data-join-check="">{join.check}</Text>
          <Text c="var(--text-secondary)">{t('web.join.waiting.hint')}</Text>
        </>
      )}
      {join.state === 'over' && (
        <Text>{fillTemplate(t('web.join.over'), { time: formatCardTime(join.againAt, locale) })}</Text>
      )}
      {join.state === 'none' && (
        <form onSubmit={ask}>
          <Stack gap={14}>
            <Text c="var(--text-secondary)">{t('web.join.lead')}</Text>
            {problem && <Alert color="var(--mantine-color-error)" variant="light" role="alert">{t(`web.join.problem.${problem}`)}</Alert>}
            <AppTextInput
              size="md"
              label={t('web.join.name')}
              value={name}
              maxLength={PERSON_NAME_MAX}
              autoComplete="name"
              enterKeyHint="send"
              onChange={(event) => setName(event.currentTarget.value)}
            />
            <AppButton type="submit" size="md" variant="default" loading={busy} disabled={!name.trim()}>{t('web.join.ask')}</AppButton>
          </Stack>
        </form>
      )}
    </Stack>
  );
}
