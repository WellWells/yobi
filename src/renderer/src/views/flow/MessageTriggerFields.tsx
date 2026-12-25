import React, { useEffect, useMemo, useState } from 'react';
import { Box, Stack, Text } from '@mantine/core';
import type { FlowVariable, MessageSourcePlatform, TriggerConfig } from '../../../../shared/types';
import { MAX_MESSAGE_CHATS, isMessageSourcePlatform, messageTriggerAccount, messageTriggerChats } from '../../../../shared/flowMessageTrigger';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { isOffered } from '../../../../shared/untried';
import { AppTextInput } from '../../components/AppTextInput';
import { LineAccountSelect } from '../../components/LineAccountSelect';
import { LineChatPicker } from '../../components/LineChatPicker';
import { SelectDropdown } from '../../components/SelectDropdown';
import { StatusLine } from '../../components/StatusLine';
import { TelegramGroupPicker } from '../../components/TelegramGroupPicker';
import { followLinePc, useLinePcStore } from '../../store/useLinePcStore';
import { computerPlatform } from '../../utils/computerPlatform';

export const DEFAULT_MESSAGE_PLATFORM: MessageSourcePlatform = computerPlatform === 'win32' ? 'lineSelf' : 'telegram';

interface MessageTriggerFieldsProps {
  value: TriggerConfig;
  patch: (p: Partial<TriggerConfig>) => void;
  t: (k: string) => string;
  variables?: readonly FlowVariable[];
  cardStyle?: React.CSSProperties;
}

interface MessageChatsFieldProps {
  platform: MessageSourcePlatform;
  account: string;
  chats: readonly string[];
  onChange: (chats: string[]) => void;
  onAccountChange: (account: string) => void;
  t: (k: string) => string;
  label: string;
  variables?: readonly FlowVariable[];
}

export const MessageChatsField: React.FC<MessageChatsFieldProps> = ({
  platform, account, chats, onChange, onAccountChange, t, label, variables,
}) => {
  const [pcNamed, setPcNamed] = useState(false);
  const onPc = account === '' || pcNamed;
  const linePcOff = useLinePcStore((s) => s.off) && onPc;
  useEffect(followLinePc, []);
  const chatsError = chats.length === 0
    ? t('flow.trigger.message.chatsRequired')
    : chats.length > MAX_MESSAGE_CHATS
      ? fillTemplate(t('flow.trigger.message.tooManyChats'), { max: String(MAX_MESSAGE_CHATS) })
      : null;
  const field = (
    <Stack gap={4}>
      {platform === 'lineSelf' ? (
        <LineChatPicker
          account={account}
          openChats={onPc}
          value={chats.join(',')}
          onChange={(next) => onChange(next.split(',').map((c) => c.trim()).filter(Boolean))}
          label={label}
          placeholder={t('flow.trigger.message.chats.placeholder')}
          hint={t(onPc ? 'flow.trigger.message.chats.lineHint' : 'flow.trigger.message.chats.lineLoginHint')}
          {...(variables ? { variables } : {})}
          {...(linePcOff ? { unavailable: t('flow.trigger.message.linePcOff') } : {})}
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
  const picksAccount = account !== '' || isOffered('line-trigger-accounts', window.electronAPI.showsUntried);
  if (platform !== 'lineSelf' || !picksAccount) return field;
  return (
    <Stack gap="sm">
      <LineAccountSelect
        value={account}
        onChange={onAccountChange}
        label={t('flow.trigger.message.account')}
        signedOutError={t('flow.trigger.message.accountSignedOut')}
        onPcNamed={setPcNamed}
      />
      {field}
    </Stack>
  );
};

export function messageSourcePlatform(trigger: Pick<TriggerConfig, 'messagePlatform'>): MessageSourcePlatform {
  return isMessageSourcePlatform(trigger.messagePlatform) ? trigger.messagePlatform : DEFAULT_MESSAGE_PLATFORM;
}

export const MessageTriggerFields: React.FC<MessageTriggerFieldsProps> = ({ value, patch, t, variables, cardStyle }) => {
  const platform = messageSourcePlatform(value);
  const account = messageTriggerAccount({ ...value, messagePlatform: platform });
  const chats = useMemo(() => messageTriggerChats(value), [value]);
  const listenTo = (messagePlatform: MessageSourcePlatform, messageAccount = ''): void =>
    patch({ messagePlatform, messageAccount: messageAccount || undefined, messageChats: [] });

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
            if (next !== platform && isMessageSourcePlatform(next)) listenTo(next);
          }}
          allowDeselect={false}
          size="sm"
        />
        <MessageChatsField
          platform={platform}
          account={account}
          chats={chats}
          onChange={(next) => patch({ messagePlatform: platform, messageChats: next })}
          onAccountChange={(next) => listenTo(platform, next)}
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
