import React, { useEffect, useMemo, useState } from 'react';
import { Stack, Text } from '@mantine/core';
import { SelectDropdown } from './SelectDropdown';
import { lineAccountsApi } from '../api/electronApi';
import { useI18nStore } from '../store/i18nStore';
import { useAppStore } from '../store/appStore';
import { lineAccountChoice } from '../utils/lineAccountName';
import type { LineAccountView } from '../../../shared/types';

const PC = 'pc';

export interface LineAccountSelectProps {
  value: string;
  onChange: (value: string) => void;
  label: string;
  hint?: string;
}

function masked(email: string): string {
  const at = email.indexOf('@');
  return at > 0 ? `${email[0]}***${email.slice(at)}` : '';
}

function names(a: LineAccountView, value: string): boolean {
  const v = value.trim();
  if (a.kind === 'pc') return v === '' || v.toLowerCase() === PC;
  return [a.id, a.handle, a.label, a.name].some((s) => s !== '' && s === v) || (a.email !== '' && masked(v) === a.email);
}

function problemKey(value: string, other: boolean, pcOff: boolean, unavailable: boolean): string {
  if (value.includes('{{')) return 'flow.error.lineAccountVariable';
  if (unavailable) return 'flow.skill.lineAccount.unavailable';
  if (other) return 'flow.skill.lineAccount.missing';
  return pcOff ? 'flow.skill.lineAccount.pcOff' : 'flow.skill.lineAccount.pcMissing';
}

export const LineAccountSelect: React.FC<LineAccountSelectProps> = ({ value, onChange, label, hint }) => {
  const t = useI18nStore((s) => s.t);
  const currentView = useAppStore((s) => s.currentView);
  const [accounts, setAccounts] = useState<LineAccountView[] | null>(null);
  const [pcOff, setPcOff] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    if (currentView !== 'flow') return;
    let live = true;
    void lineAccountsApi.list().then((result) => {
      if (!live) return;
      setAccounts(result.ok ? result.accounts : null);
      setPcOff(result.ok && result.pcOff === true);
      setUnavailable(result.ok && result.unavailable === true);
    });
    return () => {
      live = false;
    };
  }, [currentView]);

  const other = value.trim() !== '' && value.trim().toLowerCase() !== PC;
  const chosen = useMemo(() => accounts?.find((a) => names(a, value)), [accounts, value]);
  const options = useMemo(() => {
    const list = (accounts ?? []).map((a) => ({ value: a.kind === 'pc' ? PC : a.id, label: lineAccountChoice(a, t) }));
    const kept = other ? { value: value.trim(), label: value.trim() } : { value: PC, label: t('settings.lineAccounts.pc') };
    if (accounts && !chosen && !list.some((o) => o.value === kept.value)) list.push(kept);
    return list;
  }, [accounts, chosen, other, value, t]);

  const pcAlone = accounts?.length === 1 && accounts[0]?.kind === 'pc';
  if (accounts === null || (pcAlone && !other)) return null;

  const selected = chosen ? (chosen.kind === 'pc' ? PC : chosen.id) : other ? value.trim() : PC;
  const missing = t(problemKey(value, other, pcOff, unavailable));
  return (
    <Stack gap={4}>
      <SelectDropdown
        label={label}
        options={options}
        value={selected}
        onChange={(next) => onChange(next === PC ? '' : next)}
        size="sm"
        error={chosen ? undefined : missing}
      />
      {hint && <Text fz="xs" c="dimmed">{hint}</Text>}
    </Stack>
  );
};
