import React from 'react';
import { Group, Stack, Text, Button as MButton } from '@mantine/core';
import { SearchSection } from '../FreezeWhileHidden';
import { KeyRound, Link, MessageSquare, Plug, Send, Users, UsersRound } from 'lucide-react';
import dayjs from 'dayjs';
import { AppPasswordInput } from '../../../components/AppPasswordInput';
import { SectionCard, SettingRow, SettingField, SettingDivider, ToggleSwitch, SectionTitle, StatusLine } from '../components';
import { SecretHealthAlert } from '../../../components/SecretHealthAlert';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { BotConnectionNotice, BotStatusLight } from './BotConnection';
import { BotDefaultModelSetting } from './BotDefaultModelSetting';
import { BotGroupList, BotUserList, useBotAudience } from './BotAudienceSection';
import { TelegramPairingPanel } from './TelegramPairingPanel';
import { TelegramPairedUsers } from './TelegramPairedUsers';
import { BotDefaultGrants } from './BotUserPermissions';
import { TelegramLargeUploadSettings } from './TelegramLargeUploadSettings';
import { TAG_SETS } from '../hooks/useSettingsNav';
import type { useTelegramSettings } from '../hooks/useTelegramSettings';
import type { BotAccessControls } from '../hooks/useBotAccessControls';

type TelegramSettings = ReturnType<typeof useTelegramSettings>;

interface Props {
  telegram: TelegramSettings;
  /** Each paired account's grants and owner mark, edited under its row. */
  access: BotAccessControls;
  t: (key: string) => string;
  showSection: (tags: readonly string[], category: 'bots') => boolean;
  isSearching: boolean;
  sectionGap: number;
}

export const TelegramSection: React.FC<Props> = ({
  telegram, access, t, showSection, isSearching, sectionGap,
}) => {
  const settings = telegram.telegramSettings;
  const audience = useBotAudience('telegram', settings, t);
  const pendingCodes = settings?.pairing.pendingCodes ?? [];
  const pairedUsers = settings?.pairing.pairedUsers ?? [];
  const expanded = (settings?.enabled ?? false) || isSearching;

  return (
    <SearchSection shown={showSection(TAG_SETS.telegram, 'bots')}>
      <SectionCard style={{ marginBottom: sectionGap }}>
        <Group justify="space-between" align="center">
          <Group gap={8} align="center">
            <Send size={18} color="var(--mantine-color-accent)" style={{ flexShrink: 0 }} />
            <Text fz="var(--font-size-xl)" fw={700} c="var(--mantine-color-default-color)">Telegram</Text>
          </Group>
          <BotStatusLight status={settings?.runtime.status} enabled={settings?.enabled ?? false} t={t} />
        </Group>

        <SettingDivider my={16} />

        <SecretHealthAlert scopes={['telegram']} />

        {expanded && (
          <>
            <SectionTitle icon={<Plug size={15} />} label={t('settings.telegram.section.connection')} />
            <Text fz="var(--font-size-base)" c="dimmed" lh={1.6} mb={12}>
              {t('settings.telegram.hint')}
            </Text>
          </>
        )}

        <SettingRow
          label={t('settings.telegram.enabled')}
          hint={expanded ? undefined : t('settings.telegram.enabled.offHint')}
          control={
            <ToggleSwitch
              aria-label={t('settings.telegram.enabled')}
              checked={settings?.enabled ?? false}
              onChange={() => { void telegram.handleToggleTelegramEnabled(); }}
            />
          }
        />

        {expanded && (
          <>
            <Stack gap={12} mt={12}>
              <SettingField label={t('settings.telegram.tokenLabel')}>
                <Group gap={8} align="center">
                  <AppPasswordInput
                    flex={1}
                    tone="body"
                    mono
                    value={telegram.telegramTokenInput}
                    onChange={(e) => telegram.setTelegramTokenInput(e.target.value)}
                    placeholder={t('settings.telegram.tokenPlaceholder')}
                  />
                  <MButton
                    variant="default"
                    leftSection={<KeyRound size={13} />}
                    onClick={() => { void telegram.handleSaveTelegramToken(); }}
                    disabled={telegram.telegramBusy || !telegram.telegramTokenInput.trim()}
                  >
                    {t('settings.telegram.saveToken')}
                  </MButton>
                </Group>
                <Text fz="var(--font-size-sm)" c="dimmed">
                  {fillTemplate(t('settings.telegram.tokenCurrent'), {
                    value: settings?.hasToken ? (settings.tokenPreview ?? '****') : t('settings.telegram.tokenNotSet'),
                  })}
                </Text>
              </SettingField>

              {settings?.runtime.botUsername && (
                <Text fz="var(--font-size-sm)" c="dimmed">@{settings.runtime.botUsername}</Text>
              )}
              <BotConnectionNotice platform="telegram" runtime={settings?.runtime} t={t} />
            </Stack>

            <SettingDivider my={16} />

            <SectionTitle icon={<Users size={15} />} label={t('settings.telegram.section.access')} />
            <Stack gap={12}>
              <Group justify="space-between" align="center">
                <Text fz="var(--font-size-base)" fw={700} c="var(--mantine-color-default-color)">
                  {t('settings.telegram.pairing.title')}
                </Text>
                <MButton
                  variant="default"
                  leftSection={<Link size={13} />}
                  onClick={() => { void telegram.handleGeneratePairingCode(); }}
                  disabled={telegram.telegramBusy}
                >
                  {t('settings.telegram.pairing.generate')}
                </MButton>
              </Group>

              <Text fz="var(--font-size-sm)" c="dimmed" lh={1.6}>
                {t('settings.telegram.pairing.howto')}
              </Text>

              <TelegramPairingPanel
                pendingCodes={pendingCodes}
                formatExpiry={(expiresAt) => dayjs(expiresAt).format('HH:mm:ss')}
                onOpen={(code) => { void telegram.handleOpenTelegramStart(code); }}
                onCopyCode={(code) => { void telegram.handleCopyPairingCode(code); }}
                onCopyLink={(code) => { void telegram.handleCopyTelegramStartUrl(code); }}
                onRevoke={(code) => { void telegram.handleRevokePairingCode(code); }}
                t={t}
              />

              <SettingDivider my={4} />

              <Text fz="var(--font-size-sm)" fw={600} c="var(--mantine-color-default-color)">
                {t('settings.telegram.paired.title')}
              </Text>

              <Stack gap={4}>
                <Text fz="var(--font-size-sm)" c="dimmed" lh={1.6}>
                  {t('settings.bot.perm.pairedHint')}
                </Text>
                <Text fz="var(--font-size-sm)" c="dimmed" lh={1.6}>
                  {t('settings.telegram.admin.explain')}
                </Text>
              </Stack>

              <TelegramPairedUsers
                pairedUsers={pairedUsers}
                contacts={settings?.contacts ?? []}
                access={access}
                onUnpair={(userId) => { void telegram.handleUnpairTelegramUser(userId); }}
                t={t}
              />

              <BotUserList audience={audience} t={t} />

              <SettingDivider my={4} />

              <BotDefaultGrants access={access} t={t} />
            </Stack>

            <SettingDivider my={16} />

            <SectionTitle icon={<UsersRound size={15} />} label={t('settings.telegram.chats.title')} />
            <BotGroupList
              audience={audience}
              connectors={access.connectors}
              channels={settings?.channels ?? []}
              contacts={settings?.contacts ?? []}
              onForgetChannel={(chatId) => { void telegram.handleForgetTelegramChannel(chatId); }}
              header={
                <Stack gap={6}>
                  <SettingRow
                    label={t('settings.telegram.allowGroup')}
                    hint={t('settings.telegram.allowGroup.hint')}
                    alignStart
                    control={
                      <ToggleSwitch
                        aria-label={t('settings.telegram.allowGroup')}
                        checked={settings?.allowGroupCommands ?? false}
                        onChange={() => { void telegram.handleToggleTelegramGroupCommands(); }}
                      />
                    }
                  />
                  {settings?.allowGroupCommands && settings.runtime.readsAllGroupMessages === false && (
                    <StatusLine tone="warning">{t('settings.telegram.groupPrivacyHint')}</StatusLine>
                  )}
                </Stack>
              }
              t={t}
            />

            <SettingDivider my={16} />

            <SectionTitle icon={<MessageSquare size={15} />} label={t('settings.bot.section.answer')} />
            <Stack gap={12}>
              {settings && (
                <BotDefaultModelSetting
                  value={settings.llmDirect}
                  busy={telegram.telegramBusy}
                  hint={t('settings.telegram.defaultModel.hint')}
                  onUpdate={(patch) => { void telegram.handleUpdateTelegramLlmDirect(patch); }}
                  t={t}
                />
              )}

              <SettingRow
                label={t('settings.telegram.replaceLinkMessage')}
                hint={t('settings.telegram.replaceLinkMessage.hint')}
                alignStart
                control={
                  <ToggleSwitch
                    aria-label={t('settings.telegram.replaceLinkMessage')}
                    checked={settings?.replaceLinkMessage ?? true}
                    onChange={() => { void telegram.handleToggleTelegramReplaceLinkMessage(); }}
                  />
                }
              />
            </Stack>

            <SettingDivider my={16} />

            <TelegramLargeUploadSettings
              saved={settings?.largeUpload}
              reload={telegram.loadTelegramSettings}
              t={t}
            />
          </>
        )}
      </SectionCard>
    </SearchSection>
  );
};
