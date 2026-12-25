import React, { useEffect, useMemo, useState } from 'react';
import { Stack, Text } from '@mantine/core';
import { SelectDropdown } from './SelectDropdown';
import { StatusLine } from './StatusLine';
import { lineAccountsApi } from '../api/electronApi';
import { useI18nStore } from '../store/i18nStore';
import { useAppStore } from '../store/appStore';
import { lineAccountChoice } from '../utils/lineAccountName';
import { matchLineAccounts } from '../../../shared/lineAccountMatch';
import type { LineAccountView } from '../../../shared/types';

const PC = 'pc';

export interface LineAccountSelectProps {
  value: string;
  onChange: (value: string) => void;
  label: string;
  hint?: string;
  signedOutError?: string;
  onPcNamed?: (named: boolean) => void;
  onState?: (state: LineAccountState) => void;
}

export type LineAccountState = 'checking' | 'unreadable' | 'unusable' | 'ok';

function endedForGood(account: LineAccountView): boolean {
  return account.sync?.ended === true && (account.signedOut || account.autoRelogin !== true);
}

function saysPc(value: string): boolean {
  const v = value.trim();
  return v === '' || v.toLowerCase() === PC;
}

interface Listed {
  accounts: LineAccountView[];
  written: string;
  named: readonly string[];
}

function named({ accounts, written, named: byEmail }: Listed, value: string): LineAccountView[] {
  if (saysPc(value)) return accounts.filter((a) => a.kind === 'pc');
  return written ? accounts.filter((a) => byEmail.includes(a.id)) : matchLineAccounts(value, accounts);
}

function problemKey(value: string, several: boolean, pcOff: boolean, unavailable: boolean): string {
  if (value.includes('{{')) return 'flow.error.lineAccountVariable';
  if (unavailable) return 'flow.skill.lineAccount.unavailable';
  if (several) return 'flow.skill.lineAccount.several';
  if (!saysPc(value)) return 'flow.skill.lineAccount.missing';
  return pcOff ? 'flow.skill.lineAccount.pcOff' : 'flow.skill.lineAccount.pcMissing';
}

export const LineAccountSelect: React.FC<LineAccountSelectProps> = ({ value, onChange, label, hint, signedOutError, onPcNamed, onState }) => {
  const t = useI18nStore((s) => s.t);
  const currentView = useAppStore((s) => s.currentView);
  const [listed, setListed] = useState<Listed | null>(null);
  const [pcOff, setPcOff] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [unreadable, setUnreadable] = useState('');

  const written = value.includes('@') ? value.trim() : '';
  useEffect(() => {
    if (currentView !== 'flow') return;
    let live = true;
    void lineAccountsApi.list(written || undefined).then((result) => {
      if (!live) return;
      setListed(result.ok ? { accounts: result.accounts, written, named: result.named ?? [] } : null);
      setUnreadable(result.ok ? '' : result.message);
      setPcOff(result.ok && result.pcOff === true);
      setUnavailable(result.ok && result.unavailable === true);
    });
    return () => {
      live = false;
    };
  }, [currentView, written]);

  const other = !saysPc(value);
  const answer = listed && (!written || listed.written === written) ? listed : null;
  const accounts = answer?.accounts ?? null;
  const matched = useMemo(() => (answer ? named({ ...answer, written }, value) : []), [answer, written, value]);
  const chosen = matched.length === 1 ? matched[0] : undefined;
  const pcNamed = other && chosen?.kind === 'pc';
  useEffect(() => {
    onPcNamed?.(pcNamed);
  }, [onPcNamed, pcNamed]);
  const ended = onState !== undefined && chosen !== undefined && endedForGood(chosen);
  const state: LineAccountState = accounts === null ? (unreadable ? 'unreadable' : 'checking') : chosen && !ended ? 'ok' : 'unusable';
  useEffect(() => {
    onState?.(state);
  }, [onState, state]);
  const options = useMemo(() => {
    const list = (accounts ?? []).map((a) => ({ value: a.kind === 'pc' ? PC : a.id, label: lineAccountChoice(a, t) }));
    const kept = other ? { value: value.trim(), label: value.trim() } : { value: PC, label: t('settings.lineAccounts.pc') };
    if (accounts && !chosen && !list.some((o) => o.value === kept.value)) list.push(kept);
    return list;
  }, [accounts, chosen, other, value, t]);

  if (onState && state === 'unreadable') return <StatusLine tone="error">{unreadable}</StatusLine>;
  const pcAlone = accounts?.length === 1 && accounts[0]?.kind === 'pc';
  if (accounts === null || (pcAlone && !other)) return null;

  const selected = chosen ? (chosen.kind === 'pc' ? PC : chosen.id) : other ? value.trim() : PC;
  const missing = t(problemKey(value, matched.length > 1, pcOff, unavailable));
  const signedOut = chosen?.signedOut === true || chosen?.sync?.ended === true;
  const notWorking = ended ? t('settings.lineAccounts.ended') : signedOut ? signedOutError : undefined;
  return (
    <Stack gap={4}>
      <SelectDropdown
        label={label}
        options={options}
        value={selected}
        onChange={(next) => onChange(next === PC ? '' : next)}
        size="sm"
        error={!chosen ? missing : notWorking}
      />
      {hint && <Text fz="xs" c="dimmed">{hint}</Text>}
    </Stack>
  );
};
