import React, { useEffect, useMemo, useState } from 'react';
import { Group, Stack, Text } from '@mantine/core';
import { Settings } from 'lucide-react';
import { AppButton } from './AppButton';
import { MultiSelectDropdown } from './MultiSelectDropdown';
import { StatusLine } from './StatusLine';
import { telegramApi } from '../api/electronApi';
import { useAppStore } from '../store/appStore';
import { useChatNameStore } from '../store/chatNameStore';
import { useI18nStore } from '../store/i18nStore';
import { useSeenOnScreen } from '../hooks/useSeenOnScreen';
import { distinctChatLabels, savedChatOptions } from '../utils/savedChatOptions';
import type { FlowVariable, TelegramSettingsSnapshot } from '../../../shared/types';

const isGroupType = (type: string | undefined): boolean => type === 'group' || type === 'supergroup';

/** The bot's groups by name: the ones it found it can post in, then any other it has met. */
function groupsOf(snapshot: TelegramSettingsSnapshot): Array<{ id: string; name: string }> {
  const out = new Map<string, string>();
  for (const channel of snapshot.channels) {
    if (isGroupType(channel.chatType)) out.set(String(channel.chatId), channel.title || '');
  }
  for (const contact of snapshot.contacts) {
    if (contact.kind === 'chat' && isGroupType(contact.chatType) && !out.has(contact.id)) out.set(contact.id, contact.title || '');
  }
  return [...out].map(([id, name]) => ({ id, name }));
}

interface GroupList {
  groups: Array<{ id: string; name: string }>;
  /** A bot token is saved and Telegram is on: the only setup the bot's groups need. */
  configured: boolean;
}

export interface TelegramGroupPickerProps {
  /** The picked groups' ids, in order. */
  value: readonly string[];
  onChange: (value: string[]) => void;
  label: string;
  placeholder?: string;
  hint: string;
  /** The flow's settings, so a `{{var.x}}` in the field shows the setting's name. */
  variables?: readonly FlowVariable[];
}

/**
 * Picks Telegram groups the bot is in, by name. What the field holds is always a named pill (a
 * group not in the list, from another computer, is "not in the list N"; a flow setting is its
 * name), and a Telegram that is not set up says so with the way to set it up. The list is read
 * once the picker is on screen.
 */
export const TelegramGroupPicker: React.FC<TelegramGroupPickerProps> = ({ value, onChange, label, placeholder, hint, variables }) => {
  const t = useI18nStore((s) => s.t);
  const currentView = useAppStore((s) => s.currentView);
  const openSettingsCategory = useAppStore((s) => s.openSettingsCategory);
  const names = useChatNameStore((s) => s.names);
  const remember = useChatNameStore((s) => s.remember);
  const [boxRef, onScreen] = useSeenOnScreen();
  const [list, setList] = useState<GroupList | null>(null);

  useEffect(() => {
    if (currentView !== 'flow' || !onScreen) return undefined;
    let alive = true;
    void telegramApi.getSettings().then((snapshot) => {
      if (!alive) return;
      const groups = groupsOf(snapshot);
      remember(groups);
      setList({ groups, configured: snapshot.enabled && snapshot.hasToken });
    });
    return () => { alive = false; };
  }, [currentView, onScreen, remember]);

  const options = useMemo(() => {
    const groups = list?.groups ?? [];
    const named = groups.filter((group) => group.name);
    const labels = distinctChatLabels(named, t);
    const offered = named.map((group) => ({ value: group.id, label: labels.get(group.id) ?? group.name }));
    const saved = savedChatOptions([...value], new Set(offered.map((option) => option.value)), {
      t,
      variables,
      names,
      loading: list === null,
      settingsGroup: t('flow.chatPicker.group.setting'),
      missingGroup: t('flow.chatPicker.group.unlisted'),
    });
    return [...offered, ...saved];
  }, [list, value, t, variables, names]);

  return (
    <Stack gap={4} ref={boxRef}>
      <MultiSelectDropdown
        label={label}
        options={options}
        value={[...value]}
        onChange={onChange}
        searchable
        clearable
        {...(placeholder ? { placeholder } : {})}
        size="sm"
      />
      {list?.configured === false ? (
        <Group gap="xs" align="center" wrap="nowrap" data-telegram-unset="">
          <StatusLine tone="warning">{t('flow.skill.telegram_read.notSetUp')}</StatusLine>
          <AppButton
            variant="light"
            size="compact-xs"
            leftSection={<Settings size={12} />}
            onClick={() => openSettingsCategory('bots')}
            style={{ flexShrink: 0 }}
          >
            {t('flow.setup.openSettings')}
          </AppButton>
        </Group>
      ) : (
        <Text fz="xs" c="var(--text-muted)">{hint}</Text>
      )}
    </Stack>
  );
};
