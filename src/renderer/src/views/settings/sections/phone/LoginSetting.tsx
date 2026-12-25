import React, { useState } from 'react';
import { Group, Stack } from '@mantine/core';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import type { Person } from '../../../../../../shared/people';
import { LOGIN_NAME_MAX, PASSWORD_MAX, PASSWORD_MIN, loginProblem } from '../../../../../../shared/yobiApi';
import type { LoginProblem, YobiApiSnapshot } from '../../../../../../shared/yobiApi';
import { AppButton } from '../../../../components/AppButton';
import { AppPasswordInput } from '../../../../components/AppPasswordInput';
import { AppTextInput } from '../../../../components/AppTextInput';
import { SettingRow, StatusLine } from '../../components';
import type { YobiApiSettings } from '../../hooks/useYobiApiSettings';
import { Plain } from './parts';

interface Props {
  api: YobiApiSettings;
  settings: YobiApiSnapshot;
  person?: Person;
  t: (key: string) => string;
}

export const LoginSetting: React.FC<Props> = ({ api, settings, person, t }) => {
  const login = settings.logins.find((one) => one.person === person?.id);
  const [draft, setDraft] = useState<{ name: string; password: string } | null>(null);
  const [problem, setProblem] = useState<LoginProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const label = t('settings.login');

  const close = (): void => {
    setDraft(null);
    setProblem(null);
  };
  const send = async (next: { name: string; password: string } | null): Promise<void> => {
    const wrong = next && loginProblem(next.name, next.password);
    setProblem(wrong);
    if (wrong) return;
    setBusy(true);
    try {
      const refused = await api.setLogin(next, person?.id);
      if (refused) setProblem(refused);
      else close();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap={10}>
      <SettingRow
        label={label}
        hint={login
          ? fillTemplate(t('settings.login.on'), { account: login.name })
          : person ? fillTemplate(t('settings.login.hint.person'), { name: person.name }) : t('settings.login.hint')}
        control={draft ? null : (
          <Group gap={6} wrap="nowrap">
            <AppButton variant="default" onClick={() => setDraft({ name: login?.name ?? '', password: '' })}>{t(login ? 'settings.login.change' : 'settings.login.set')}</AppButton>
            {login && <AppButton variant="default" loading={busy} onClick={() => { void send(null); }}>{t('settings.login.remove')}</AppButton>}
          </Group>
        )}
      />
      {draft && (
        <form onSubmit={(event) => { event.preventDefault(); void send(draft); }}>
          <Stack gap={10} maw={360}>
            <AppTextInput
              autoFocus
              label={t('web.signIn.account')}
              value={draft.name}
              maxLength={LOGIN_NAME_MAX}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setDraft({ ...draft, name: event.currentTarget.value })}
            />
            <AppPasswordInput
              label={t('web.signIn.password')}
              value={draft.password}
              maxLength={PASSWORD_MAX}
              autoComplete="new-password"
              onChange={(event) => setDraft({ ...draft, password: event.currentTarget.value })}
            />
            <Plain>{fillTemplate(t('settings.login.rule'), { count: String(PASSWORD_MIN) })}</Plain>
            {login && <Plain>{t('settings.login.changing')}</Plain>}
            {settings.hostKind === 'lan' && <StatusLine tone="warning">{t('settings.login.lan')}</StatusLine>}
            {problem && <StatusLine tone="error">{fillTemplate(t(`settings.login.problem.${problem}`), { count: String(PASSWORD_MIN) })}</StatusLine>}
            <Group gap={6}>
              <AppButton type="submit" variant="default" loading={busy} disabled={!draft.name.trim() || !draft.password}>{t('common.save')}</AppButton>
              <AppButton variant="default" onClick={close}>{t('dialog.cancel')}</AppButton>
            </Group>
          </Stack>
        </form>
      )}
    </Stack>
  );
};
