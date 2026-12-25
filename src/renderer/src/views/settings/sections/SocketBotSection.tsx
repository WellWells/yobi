import React from 'react';
import { Box, Group, Stack, Text, Button as MButton } from '@mantine/core';
import { SearchSection } from '../FreezeWhileHidden';
import { KeyRound, MessageSquare, Plug, Users, UsersRound } from 'lucide-react';
import { AppPasswordInput } from '../../../components/AppPasswordInput';
import { isWebClient } from '../../../utils/webClient';
import { AtComputer, SectionCard, SettingRow, SettingField, SettingDivider, ToggleSwitch, SectionTitle } from '../components';
import { BotConnectionNotice, BotStatusLight } from './BotConnection';
import { BotDefaultModelSetting } from './BotDefaultModelSetting';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { BOT_PLATFORM_NAMES, SOCKET_BOT_SECRET_FIELDS, hasSocketBotSecrets } from '../../../../../shared/types';
import type { SocketBotPlatform } from '../../../../../shared/types';
import { TAG_SETS } from '../hooks/useSettingsNav';
import { SecretHealthAlert } from '../../../components/SecretHealthAlert';
import { LinePairedUsers } from './LinePairedUsers';
import { LineBotAccounts } from './LineBotAccounts';
import { BotDefaultGrants } from './BotUserPermissions';
import { BotGroupList, BotUserList, useBotAudience } from './BotAudienceSection';
import { SocketBotPairingPanel } from './SocketBotPairingPanel';
import { SocketBotSetupGuide, hasSocketBotSetupGuide } from './SocketBotSetupGuide';
import { ExternalLink } from './lineLinks';
import type { SocketBotSettingsControls } from '../hooks/useSocketBotSettings';
import type { BotAccessControls } from '../hooks/useBotAccessControls';

interface PlatformCopy {
  hint: string;
  pairingHint: string | null;
  defaultsHint?: string;
  ownAccount?: true;
}

const PLATFORM_COPY: Readonly<Record<SocketBotPlatform, PlatformCopy>> = {
  discord: { hint: 'settings.discord.hint', pairingHint: 'settings.socketBot.pairing.hint' },
  slack: { hint: 'settings.slack.hint', pairingHint: 'settings.socketBot.pairing.hint' },
  lineSelf: { hint: 'settings.lineSelf.hint', pairingHint: null, defaultsHint: 'settings.lineSelf.defaults.hint', ownAccount: true },
};

interface Props {
  bot: SocketBotSettingsControls;
  access: BotAccessControls;
  t: (key: string) => string;
  showSection: (tags: readonly string[], category: 'bots') => boolean;
  isSearching: boolean;
  sectionGap: number;
}

export const SocketBotSection: React.FC<Props> = ({ bot, access, t, showSection, isSearching, sectionGap }) => {
  const { platform, settings } = bot;
  const audience = useBotAudience(platform, settings, t);
  const name = BOT_PLATFORM_NAMES[platform];
  const runtime = settings?.runtime;
  const account = runtime?.account;
  const expanded = !isWebClient() && ((settings?.enabled ?? false) || isSearching);
  const fields = SOCKET_BOT_SECRET_FIELDS[platform];
  const typed = fields.some((field) => bot.secretInputs[field]?.trim());
  const copy = PLATFORM_COPY[platform];

  return (
    <SearchSection shown={showSection(TAG_SETS[platform], 'bots')}>
      <SectionCard style={{ marginBottom: sectionGap }}>
        <SectionTitle
          lead
          mb={0}
          icon={<MessageSquare size={18} color="var(--mantine-color-accent)" style={{ flexShrink: 0 }} />}
          label={name}
          rightSection={<BotStatusLight status={runtime?.status} enabled={settings?.enabled ?? false} t={t} />}
        />

        <SettingDivider my={16} />

        {hasSocketBotSecrets(platform) && <SecretHealthAlert scopes={[platform]} />}

        {expanded && (
          <>
            <SectionTitle icon={<Plug size={15} />} label={t('settings.socketBot.section.connection')} />
            <Text fz="var(--font-size-base)" c="dimmed" lh={1.6} mb={12}>
              {t(copy.hint)}
            </Text>
            {hasSocketBotSetupGuide(platform) && (
              <Box mb={12}>
                <SocketBotSetupGuide platform={platform} t={t} />
              </Box>
            )}
          </>
        )}

        <SettingRow
          label={fillTemplate(t('settings.socketBot.enabled'), { platform: name })}
          hint={expanded || isWebClient() ? undefined : t('settings.socketBot.enabled.offHint')}
          control={<AtComputer><ToggleSwitch aria-label={fillTemplate(t('settings.socketBot.enabled'), { platform: name })} checked={settings?.enabled ?? false} onChange={() => { void bot.toggleEnabled(); }} /></AtComputer>}
        />

        {expanded && (
          <>
            <Stack gap={12} mt={12}>
              {fields.map((field) => {
                const saved = settings?.secrets[field];
                return (
                  <SettingField key={field} label={t(`settings.socketBot.secret.${platform}.${field}`)}>
                    <AppPasswordInput
                      tone="body"
                      mono
                      value={bot.secretInputs[field] ?? ''}
                      onChange={(e) => bot.setSecretInput(field, e.target.value)}
                      placeholder={t('settings.socketBot.secretPlaceholder')}
                    />
                    <Text fz="var(--font-size-sm)" c="dimmed">
                      {fillTemplate(t('settings.socketBot.secretCurrent'), {
                        value: saved?.has ? (saved.preview || '****') : t('settings.socketBot.notSet'),
                      })}
                    </Text>
                  </SettingField>
                );
              })}

              {fields.length > 0 && (
                <Group justify="flex-end">
                  <MButton
                    variant="default"
                    leftSection={<KeyRound size={13} />}
                    onClick={() => { void bot.saveSecrets(); }}
                    disabled={bot.busy || !typed}
                  >
                    {t('settings.socketBot.saveSecrets')}
                  </MButton>
                </Group>
              )}

              <BotConnectionNotice platform={platform} runtime={runtime} t={t} />
              {platform === 'lineSelf' && <LineBotAccounts t={t} />}
            </Stack>

            <SettingDivider my={16} />

            <SectionTitle icon={<Users size={15} />} label={t('settings.socketBot.section.access')} />
            <Stack gap={12}>
              {!copy.ownAccount && (
                <Group justify="space-between" align="center" gap={8}>
                  <Text fz="var(--font-size-sm)" c="var(--mantine-color-default-color)">
                    {account
                      ? [account.name, account.workspace].filter(Boolean).join(' · ')
                      : t('settings.socketBot.account.unknown')}
                  </Text>
                  {account?.inviteUrl && <ExternalLink url={account.inviteUrl} label={t('settings.discord.invite')} />}
                </Group>
              )}

              {copy.pairingHint !== null && (
                <SocketBotPairingPanel
                  pendingCodes={settings?.pairing.pendingCodes ?? []}
                  connected={runtime?.status === 'running'}
                  busy={bot.busy}
                  onGenerate={() => { void bot.generatePairingCode(); }}
                  onRevoke={(code) => { void bot.revokePairingCode(code); }}
                  hint={t(copy.pairingHint)}
                  t={t}
                />
              )}

              <SettingDivider my={4} />

              <Text fz="var(--font-size-sm)" fw={600} c="var(--mantine-color-default-color)">{t('settings.socketBot.paired.title')}</Text>
              <Text fz="var(--font-size-sm)" c="dimmed" lh={1.6}>{t('settings.bot.perm.pairedHint')}</Text>
              <LinePairedUsers
                pairedUsers={settings?.pairing.pairedUsers ?? []}
                access={access}
                onUnpair={(userId) => { void bot.unpairUser(userId); }}
                {...(copy.ownAccount && account ? { fixedUserId: account.id } : {})}
                t={t}
                copy={{
                  empty: t('settings.socketBot.paired.empty'),
                  unknownName: t('settings.socketBot.paired.unknownName'),
                  remove: t('settings.socketBot.paired.remove'),
                  removeTitle: t('settings.socketBot.paired.removeTitle'),
                }}
              />

              <BotUserList audience={audience} t={t} />

              <SettingDivider my={4} />

              <BotDefaultGrants access={access} t={t} {...(copy.defaultsHint ? { hint: t(copy.defaultsHint) } : {})} />
            </Stack>

            <SettingDivider my={16} />

            <SectionTitle icon={<UsersRound size={15} />} label={t('settings.bot.group.title')} />
            <BotGroupList audience={audience} connectors={access.connectors} t={t} />

            <SettingDivider my={16} />

            <SectionTitle icon={<MessageSquare size={15} />} label={t('settings.bot.section.answer')} />
            <Stack gap={12}>
              {settings && (
                <BotDefaultModelSetting
                  value={settings.llmDirect}
                  busy={bot.busy}
                  hint={t('settings.socketBot.defaultModel.hint')}
                  onUpdate={(patch) => { void bot.updateLlmDirect(patch); }}
                  t={t}
                />
              )}
            </Stack>
          </>
        )}
      </SectionCard>
    </SearchSection>
  );
};
