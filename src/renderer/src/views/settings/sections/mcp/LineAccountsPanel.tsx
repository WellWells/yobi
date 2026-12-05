import React, { useCallback, useEffect, useState } from 'react';
import { Group, Stack } from '@mantine/core';
import { Plus, RefreshCw } from 'lucide-react';
import { AppButton } from '../../../../components/AppButton';
import { SelectDropdown } from '../../../../components/SelectDropdown';
import { SettingDivider } from '../../../../components/SettingDivider';
import { SettingRow } from '../../../../components/SettingRow';
import { StatusLine } from '../../../../components/StatusLine';
import { lineAccountsApi } from '../../../../api/electronApi';
import { useWhenShown } from '../../../../hooks/useWhenShown';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import type { LineAccountsResult, LineAccountView } from '../../../../../../shared/types';
import { lineAccountName } from '../../../../utils/lineAccountName';
import { LineAccountsRow, PC_OFF_ROW, copying, type Renaming } from './LineAccountsRow';
import { LineSignInForm } from './LineSignInForm';
import { LineDeleteHistoryModal, LineLogoutModal } from './LineLogoutModal';

type T = (key: string) => string;

const COPY_POLL_MS = 3_000;

export { lineAccountName };

function conflictNotes(accounts: LineAccountView[], t: T): string[] {
  const pc = accounts.find((a) => a.kind === 'pc' && a.conflict);
  if (!pc) return [];
  return accounts
    .filter((a) => a.kind === 'native' && a.conflict)
    .map((a) => fillTemplate(t('settings.lineAccounts.conflictNote'), { pc: lineAccountName(pc, t), login: lineAccountName(a, t) }));
}

interface Props {
  t: T;
}

export const LineAccountsPanel: React.FC<Props> = ({ t }) => {
  const [accounts, setAccounts] = useState<LineAccountView[]>([]);
  const [pcOff, setPcOff] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [scope, setScope] = useState('all');
  const [message, setMessage] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<Renaming | null>(null);
  const [loggingOut, setLoggingOut] = useState<LineAccountView | null>(null);
  const [deleting, setDeleting] = useState<LineAccountView | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const take = useCallback((result: LineAccountsResult): boolean => {
    if (!result.ok) {
      setMessage(result.message);
      return false;
    }
    setAccounts(result.accounts);
    setPcOff(result.pcOff === true);
    setUnavailable(result.unavailable === true);
    setScope(result.scope);
    setMessage(result.message ?? '');
    setNotice(result.notice ?? '');
    return true;
  }, []);

  const run = async (what: string, call: () => Promise<LineAccountsResult>): Promise<boolean> => {
    setBusy(what);
    try {
      return take(await call());
    } finally {
      setBusy(null);
    }
  };

  const reload = useCallback(async (): Promise<void> => {
    take(await lineAccountsApi.list());
  }, [take]);

  useEffect(() => { void reload(); }, [reload]);
  const shownRef = useWhenShown(() => { void reload(); });

  const anyCopying = accounts.some(copying);
  useEffect(() => {
    if (!anyCopying) return undefined;
    const timer = setInterval(() => {
      void lineAccountsApi.list().then((next) => {
        if (!next.ok) return;
        setAccounts(next.accounts);
        setPcOff(next.pcOff === true);
        setScope(next.scope);
        if (next.message) setMessage(next.message);
        if (next.notice) setNotice(next.notice);
      });
    }, COPY_POLL_MS);
    return () => clearInterval(timer);
  }, [anyCopying]);

  const natives = accounts.filter((a) => a.kind === 'native' && !a.signedOut);
  const scopeOptions = [
    { value: 'all', label: t('settings.lineAccounts.scope.all') },
    ...accounts.filter((a) => !a.signedOut).map((a) => ({ value: a.id, label: lineAccountName(a, t) })),
  ];

  const saveLabel = async (): Promise<void> => {
    if (!renaming) return;
    if (await run(`label:${renaming.id}`, () => lineAccountsApi.label(renaming.id, renaming.label))) setRenaming(null);
  };

  const logout = async (history: 'keep' | 'delete'): Promise<void> => {
    if (!loggingOut) return;
    const id = loggingOut.id;
    if (await run(`logout:${id}`, () => lineAccountsApi.logout(id, history))) setLoggingOut(null);
  };

  const deleteHistory = async (): Promise<void> => {
    if (!deleting) return;
    const id = deleting.id;
    if (await run(`delete:${id}`, () => lineAccountsApi.logout(id, 'delete'))) setDeleting(null);
  };

  const rows = pcOff ? [PC_OFF_ROW, ...accounts] : accounts;
  const switchPc = (on: boolean): void => { void run('pc', () => lineAccountsApi.setPcInUse(on)); };

  return (
    <Stack ref={shownRef} gap={8} mt={8}>
      {}
      {rows.length > 0 && (
        <Stack gap={0}>
          {rows.map((a) => (
            <LineAccountsRow
              key={a.id}
              account={a}
              pcOff={a === PC_OFF_ROW}
              onPcSwitch={switchPc}
              busy={busy}
              renaming={renaming}
              setRenaming={setRenaming}
              onSaveLabel={() => { void saveLabel(); }}
              onSignIn={() => setSigningIn(true)}
              onLogout={setLoggingOut}
              onDeleteHistory={setDeleting}
              onRelogin={(row) => { void run(`relogin:${row.id}`, () => lineAccountsApi.setRelogin(row.id, !row.autoRelogin)); }}
              t={t}
            />
          ))}
        </Stack>
      )}
      {conflictNotes(accounts, t).map((note) => <StatusLine key={note} tone="warning">{note}</StatusLine>)}
      {message && <StatusLine tone="error">{message}</StatusLine>}
      {notice.split('\n').filter(Boolean).map((line) => <StatusLine key={line} tone="warning">{line}</StatusLine>)}
      {}
      {unavailable && <StatusLine tone="warning">{t('settings.lineAccounts.unavailable')}</StatusLine>}
      {!unavailable && (signingIn ? (
        <LineSignInForm onClose={() => setSigningIn(false)} onDone={() => { setSigningIn(false); void reload(); }} t={t} />
      ) : (
        <Group gap="xs">
          <AppButton variant="default" size="compact-sm" leftSection={<Plus size={13} />} onClick={() => setSigningIn(true)}>
            {t('settings.lineAccounts.add')}
          </AppButton>
          {natives.length > 0 && (
            <AppButton
              variant="default"
              size="compact-sm"
              leftSection={<RefreshCw size={13} />}
              loading={busy === 'sync'}
              disabled={busy !== null && busy !== 'sync'}
              onClick={() => { void run('sync', () => lineAccountsApi.sync()); }}
            >
              {t('settings.lineAccounts.syncNow')}
            </AppButton>
          )}
        </Group>
      ))}
      {}
      {accounts.length > 1 && (
        <>
          <SettingDivider my={4} />
          <SettingRow
            label={t('settings.lineAccounts.scope.label')}
            hint={t('settings.lineAccounts.scope.hint')}
            control={(
              <SelectDropdown
                aria-label={t('settings.lineAccounts.scope.label')}
                value={scope}
                options={scopeOptions}
                disabled={busy !== null}
                onChange={(value) => { void run('scope', () => lineAccountsApi.setScope(value)); }}
                w={200}
              />
            )}
          />
        </>
      )}
      <LineLogoutModal
        name={loggingOut ? lineAccountName(loggingOut, t) : null}
        busy={busy?.startsWith('logout:') ?? false}
        onClose={() => setLoggingOut(null)}
        onConfirm={(history) => { void logout(history); }}
        t={t}
      />
      <LineDeleteHistoryModal
        name={deleting ? lineAccountName(deleting, t) : null}
        busy={busy?.startsWith('delete:') ?? false}
        onClose={() => setDeleting(null)}
        onConfirm={() => { void deleteHistory(); }}
        t={t}
      />
    </Stack>
  );
};
