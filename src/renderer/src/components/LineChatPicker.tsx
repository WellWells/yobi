import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Group, Stack, Text } from '@mantine/core';
import { RefreshCw, Settings } from 'lucide-react';
import { MultiSelectDropdown } from './MultiSelectDropdown';
import { nameProps } from './a11y';
import { AppButton } from './AppButton';
import { lineApi } from '../api/electronApi';
import { useI18nStore } from '../store/i18nStore';
import { useAppStore } from '../store/appStore';
import { useChatNameStore } from '../store/chatNameStore';
import { useSeenOnScreen } from '../hooks/useSeenOnScreen';
import { distinctChatLabels, savedChatOptions } from '../utils/savedChatOptions';
import type { FlowVariable, LineChatListResult } from '../../../shared/types';

export interface LineChatPickerProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  hint?: string;
  placeholder?: string;
  variables?: readonly FlowVariable[];
  account?: string;
  openChats?: boolean;
  unavailable?: string;
}

const GROUP_ORDER = ['personal', 'group', 'multi', 'open', 'official', 'unknown'] as const;

function splitIds(value: string): string[] {
  return value.split(',').map((id) => id.trim()).filter(Boolean);
}

export const LineChatPicker: React.FC<LineChatPickerProps> = ({ value, onChange, label, hint, placeholder, variables, account = '', openChats = true, unavailable }) => {
  const t = useI18nStore((s) => s.t);
  const openSettingsCategory = useAppStore((s) => s.openSettingsCategory);
  const currentView = useAppStore((s) => s.currentView);
  const names = useChatNameStore((s) => s.names);
  const remember = useChatNameStore((s) => s.remember);
  const [boxRef, onScreen] = useSeenOnScreen();
  const [result, setResult] = useState<LineChatListResult | null>(null);

  const latest = useRef(0);
  const load = useCallback(() => {
    setResult(null);
    const asked = ++latest.current;
    void lineApi.listChats(account.trim() || undefined).then((next) => {
      if (asked !== latest.current) return;
      setResult(next);
      if (next.ok) remember(next.chats);
    });
  }, [remember, account]);

  useEffect(() => {
    if (unavailable || currentView !== 'flow' || !onScreen) return;
    load();
  }, [unavailable, currentView, onScreen, load]);

  const selected = useMemo(() => splitIds(value), [value]);
  const shown = useMemo<LineChatListResult | null>(
    () => (unavailable ? { ok: false, reason: 'disabled', message: unavailable } : result),
    [unavailable, result],
  );

  const options = useMemo(() => {
    const chats = shown?.ok ? shown.chats.filter((chat) => openChats || chat.type !== 'open') : [];
    const labels = distinctChatLabels(
      chats.map((chat) => ({ id: chat.id, name: chat.name, kind: chat.type })),
      t,
      (kind) => t(`flow.skill.line_read.chatGroup.${(GROUP_ORDER as readonly string[]).includes(kind) ? kind : 'unknown'}`),
    );
    const byGroup = new Map<string, { value: string; label: string }[]>();
    for (const chat of chats) {
      const key = (GROUP_ORDER as readonly string[]).includes(chat.type) ? chat.type : 'unknown';
      const bucket = byGroup.get(key) ?? [];
      bucket.push({ value: chat.id, label: labels.get(chat.id) ?? chat.name });
      byGroup.set(key, bucket);
    }
    const groups = GROUP_ORDER
      .filter((key) => byGroup.has(key))
      .map((key) => ({ group: t(`flow.skill.line_read.chatGroup.${key}`), items: byGroup.get(key) ?? [] }));

    const loading = shown === null;
    const saved = savedChatOptions(selected, new Set(chats.map((chat) => chat.id)), {
      t,
      variables,
      names,
      loading,
      settingsGroup: t('flow.chatPicker.group.setting'),
      missingGroup: t(loading ? 'flow.skill.line_read.chat.loading' : 'flow.skill.line_read.chatGroup.unavailable'),
    });
    return [...groups, ...saved];
  }, [shown, openChats, selected, t, variables, names]);

  const loading = shown === null;
  const failed = shown !== null && !shown.ok;

  return (
    <Stack gap={4} ref={boxRef}>
      <MultiSelectDropdown
        {...nameProps(label, t('flow.skill.line_read.chat'))}
        options={options}
        value={selected}
        onChange={(next) => onChange(next.join(','))}
        searchable
        clearable
        nothingFoundMessage={t('flow.skill.line_read.chat.noMatch')}
        placeholder={loading ? t('flow.skill.line_read.chat.loading') : placeholder ?? t('flow.skill.line_read.chat.placeholder')}
        size="sm"
      />
      {loading && <Text fz="xs" c="var(--text-muted)" fs="italic">{t('flow.skill.line_read.chat.firstLoad')}</Text>}
      {hint && !failed && !loading && <Text fz="xs" c="var(--text-muted)">{hint}</Text>}
      {placeholder === undefined && !failed && !loading && selected.length === 0 && (
        <Text fz="xs" c="var(--text-muted)" fs="italic">{t('flow.skill.line_read.chat.blankHint')}</Text>
      )}
      {shown !== null && !shown.ok && (
        <Group gap="xs" align="center" wrap="nowrap">
          <Text fz="xs" c="var(--warning-text)" style={{ flex: 1 }}>{shown.message}</Text>
          {shown.reason === 'disabled' ? (
            <AppButton
              variant="light"
              size="compact-xs"
              leftSection={<Settings size={12} />}
              onClick={() => openSettingsCategory('connectors')}
              style={{ flexShrink: 0 }}
            >
              {t('flow.setup.openSettings')}
            </AppButton>
          ) : (
            <AppButton
              variant="light"
              size="compact-xs"
              leftSection={<RefreshCw size={12} />}
              onClick={load}
              style={{ flexShrink: 0 }}
            >
              {t('flow.skill.line_read.chat.retry')}
            </AppButton>
          )}
        </Group>
      )}
    </Stack>
  );
};
