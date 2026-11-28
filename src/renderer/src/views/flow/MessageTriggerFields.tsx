import React, { useMemo } from 'react';
import { Box, Stack, Text } from '@mantine/core';
import type { FlowVariable, MessageSourcePlatform, TriggerConfig } from '../../../../shared/types';
import { MAX_MESSAGE_CHATS, isMessageSourcePlatform, messageTriggerChats } from '../../../../shared/flowMessageTrigger';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { AppTextInput } from '../../components/AppTextInput';
import { LineChatPicker } from '../../components/LineChatPicker';
import { SelectDropdown } from '../../components/SelectDropdown';
import { StatusLine } from '../../components/StatusLine';
import { TelegramGroupPicker } from '../../components/TelegramGroupPicker';
import { hostPlatform } from '../../utils/hostPlatform';

/** LINE is read from LINE for Windows; elsewhere a new trigger starts on Telegram. */
export const DEFAULT_MESSAGE_PLATFORM: MessageSourcePlatform = hostPlatform === 'win32' ? 'lineSelf' : 'telegram';

interface MessageTriggerFieldsProps {
  value: TriggerConfig;
  patch: (p: Partial<TriggerConfig>) => void;
  t: (k: string) => string;
  variables?: readonly FlowVariable[];
  cardStyle?: React.CSSProperties;
}

interface MessageChatsFieldProps {
  platform: MessageSourcePlatform;
  chats: readonly string[];
  onChange: (chats: string[]) => void;
  t: (k: string) => string;
  /** The field's name: "Chats" in the trigger, the setup question in the template wizard. */
  label: string;
  variables?: readonly FlowVariable[];
}

/**
 * The chats a message trigger hears: the platform's own chat picker, then what is wrong with the
 * pick. The trigger form and the template wizard both draw this one, so the two never differ.
 */
export const MessageChatsField: React.FC<MessageChatsFieldProps> = ({ platform, chats, onChange, t, label, variables }) => {
  const chatsError = chats.length === 0
    ? t('flow.trigger.message.chatsRequired')
    : chats.length > MAX_MESSAGE_CHATS
      ? fillTemplate(t('flow.trigger.message.tooManyChats'), { max: String(MAX_MESSAGE_CHATS) })
      : null;
  return (
    <Stack gap={4}>
      {platform === 'lineSelf' ? (
        <LineChatPicker
          value={chats.join(',')}
          onChange={(next) => onChange(next.split(',').map((c) => c.trim()).filter(Boolean))}
          label={label}
          placeholder={t('flow.trigger.message.chats.placeholder')}
          hint={t('flow.trigger.message.chats.lineHint')}
          {...(variables ? { variables } : {})}
        />
      ) : (
        <TelegramGroupPicker
          value={[...chats]}
          onChange={onChange}
          label={label}
          hint={t('flow.trigger.message.chats.telegramHint')}
          {...(variables ? { variables } : {})}
        />
      )}
      {chatsError && <StatusLine tone="error">{chatsError}</StatusLine>}
    </Stack>
  );
};

/** The trigger's source, read as the runtime reads it: anything unknown is the default. */
export function messageSourcePlatform(trigger: Pick<TriggerConfig, 'messagePlatform'>): MessageSourcePlatform {
  return isMessageSourcePlatform(trigger.messagePlatform) ? trigger.messagePlatform : DEFAULT_MESSAGE_PLATFORM;
}

/**
 * The "message" trigger: which app, which chats, which words. Each field: label → field → error →
 * hint, as in the rest of the flow settings. Switching the app clears the chats: a LINE chat is
 * not a Telegram group.
 */
export const MessageTriggerFields: React.FC<MessageTriggerFieldsProps> = ({ value, patch, t, variables, cardStyle }) => {
  const platform = messageSourcePlatform(value);
  const chats = useMemo(() => messageTriggerChats(value), [value]);

  return (
    <Box p="sm" style={cardStyle}>
      <Stack gap="sm">
        <SelectDropdown
          label={t('flow.trigger.message.platform')}
          value={platform}
          options={[
            { value: 'lineSelf', label: t('flow.trigger.message.platform.lineSelf') },
            { value: 'telegram', label: t('flow.trigger.message.platform.telegram') },
          ]}
          onChange={(next) => {
            if (next !== platform && isMessageSourcePlatform(next)) patch({ messagePlatform: next, messageChats: [] });
          }}
          allowDeselect={false}
          size="sm"
        />
        {platform === 'lineSelf' && hostPlatform !== 'win32' && (
          <StatusLine tone="warning">{t('flow.trigger.message.lineWindowsOnly')}</StatusLine>
        )}

        <MessageChatsField
          platform={platform}
          chats={chats}
          onChange={(next) => patch({ messagePlatform: platform, messageChats: next })}
          t={t}
          label={t('flow.trigger.message.chats')}
          {...(variables ? { variables } : {})}
        />

        <Stack gap={4}>
          <AppTextInput
            label={t('flow.trigger.message.keyword')}
            placeholder={t('flow.trigger.message.keyword.placeholder')}
            value={value.messageKeyword ?? ''}
            onChange={(e) => patch({ messagePlatform: platform, messageKeyword: e.currentTarget.value })}
            size="sm"
          />
          <Text fz="xs" c="dimmed">{t('flow.trigger.message.keyword.hint')}</Text>
        </Stack>

        <Text fz="xs" c="dimmed">{t('flow.trigger.message.hint')}</Text>
      </Stack>
    </Box>
  );
};
