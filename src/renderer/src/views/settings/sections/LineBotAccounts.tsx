import React, { useEffect, useState } from 'react';
import { Stack } from '@mantine/core';
import { SettingRow } from '../../../components/SettingRow';
import { StatusLine } from '../../../components/StatusLine';
import { ToggleSwitch } from '../../../components/ToggleSwitch';
import { lineAccountsApi } from '../../../api/electronApi';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import type { LineAccountsResult, LineAccountView } from '../../../../../shared/types';
import { lineAccountName } from './mcp/LineAccountsPanel';

interface Props {
  t: (key: string) => string;
}

export const LineBotAccounts: React.FC<Props> = ({ t }) => {
  const [accounts, setAccounts] = useState<LineAccountView[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const take = (result: LineAccountsResult): void => {
    if (!result.ok) {
      setMessage(result.message);
      return;
    }
    setAccounts(result.accounts);
    setMessage('');
  };

  useEffect(() => {
    let live = true;
    void lineAccountsApi.list().then((result) => { if (live) take(result); });
    return () => { live = false; };
  }, []);

  const shown = accounts.filter((a) => !a.signedOut);
  if (!shown.some((a) => a.kind === 'native')) return null;

  const toggle = async (a: LineAccountView): Promise<void> => {
    setBusy(a.id);
    try {
      take(await lineAccountsApi.setBot(a.id, !a.bot));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Stack gap={10}>
      {shown.map((a) => {
        const name = lineAccountName(a, t);
        return (
          <SettingRow
            key={a.id}
            label={name}
            hint={a.bot ? t('settings.lineAccounts.bot.onHint') : undefined}
            control={(
              <ToggleSwitch
                aria-label={fillTemplate(t('settings.lineAccounts.bot'), { name })}
                checked={a.bot}
                disabled={busy !== null}
                onChange={() => { void toggle(a); }}
              />
            )}
          />
        );
      })}
      {message && <StatusLine tone="error">{message}</StatusLine>}
    </Stack>
  );
};
