import React, { useState } from 'react';
import { ActionIcon, Box, Group, Stack, Text } from '@mantine/core';
import { Menu } from '../../../components/AppMenu';
import { SearchSection } from '../FreezeWhileHidden';
import { CircleUserRound, LogIn, LogOut, EllipsisVertical, RotateCcw } from 'lucide-react';
import {
  GroupHeader, SectionCard, SectionNote, SectionTitle, SettingRow, ToggleSwitch, VisibilityToggle,
} from '../components';
import { AccountStatusPill, pillStateOf } from './AccountStatusPill';
import { HiddenSourceBadge, sourceNameColor } from './HiddenSourceBadge';
import { AppButton } from '../../../components/AppButton';
import { AtComputer } from '../../../components/AtComputer';
import { DangerMenuItem } from '../../../components/DangerMenuItem';
import { TooltipTarget } from '../../../components/TooltipTarget';
import { WebDialog } from '../../../components/WebDialog';
import { getModelIconByUrl } from '../../../config/models';
import { useHiddenSources } from '../hooks/useHiddenSources';
import { TAG_SETS } from '../hooks/useSettingsNav';
import type { useAccountSettings } from '../hooks/useAccountSettings';
import {
  PROVIDERS, PROVIDER_LABELS, PROVIDER_URLS,
} from '../../../../../shared/types';
import type { AuthProvider, HiddenSources, Provider } from '../../../../../shared/types';
import { Z_POPOVER } from '../../../config/zLayers';
import { fillTemplate } from '../../../../../shared/fillTemplate';

type AccountSettings = ReturnType<typeof useAccountSettings>;

interface Props {
  account: AccountSettings;
  t: (key: string) => string;
  showSection: (tags: readonly string[], category: 'accounts') => boolean;
  sectionGap: number;
}

const RowMenu: React.FC<{
  busy: boolean;
  onLogout?: () => void;
  onReset: () => void;
  t: (key: string) => string;
}> = ({ busy, onLogout, onReset, t }) => (
  <Menu position="bottom-end" radius="sm" withinPortal zIndex={Z_POPOVER}>
    <Menu.Target>
      <TooltipTarget label={t('common.moreActions')} position="bottom">
        <ActionIcon variant="default" size={30} aria-label={t('common.moreActions')} loading={busy}>
          <EllipsisVertical size={14} />
        </ActionIcon>
      </TooltipTarget>
    </Menu.Target>
    <Menu.Dropdown>
      {onLogout && (
        <>
          <Menu.Item leftSection={<LogOut size={14} />} onClick={onLogout}>
            {t('settings.accounts.logout')}
          </Menu.Item>
          <Menu.Divider />
        </>
      )}
      <DangerMenuItem leftSection={<RotateCcw size={14} />} onClick={onReset}>
        {t('settings.accounts.reset.action')}
      </DangerMenuItem>
    </Menu.Dropdown>
  </Menu>
);

export const ModelSourcesSection: React.FC<Props> = ({ account, t, showSection, sectionGap }) => {
  const [confirmLogout, setConfirmLogout] = useState<AuthProvider | null>(null);
  const [confirmReset, setConfirmReset] = useState<Provider | null>(null);
  const sources = useHiddenSources();
  const confirmLabel = confirmLogout ? PROVIDER_LABELS[confirmLogout] : '';
  const resetLabel = confirmReset ? PROVIDER_LABELS[confirmReset] : '';
  const resetSignsOut = confirmReset !== null && account.statuses[confirmReset] === true;
  const resetDetailKey = resetSignsOut
    ? 'settings.accounts.reset.confirm.detailSignOut'
    : 'settings.accounts.reset.confirm.detail';

  return (
    <Box>
      <SearchSection shown={showSection(TAG_SETS.accounts, 'accounts')}>
        <SectionCard style={{ marginBottom: sectionGap }}>
          <SectionTitle icon={<CircleUserRound size={15} />} label={t('settings.accounts.title')} />
          <SectionNote mb={0}>{t('settings.accounts.hint')}</SectionNote>
          <SectionNote>{t('settings.modelSources.hint')}</SectionNote>

          <Stack gap={0}>
            {PROVIDERS.map((provider, index) => {
              const Icon = getModelIconByUrl(PROVIDER_URLS[provider]);
              const loggedIn = account.statuses[provider];
              const busy = account.busy[provider];
              const pillState = pillStateOf(loggedIn);
              const providerHidden = sources.hidden.providers.includes(provider);
              const afterHiding: HiddenSources = {
                ...sources.hidden,
                providers: [...sources.hidden.providers, provider],
              };
              const blocked = !providerHidden && !sources.canApply(afterHiding);
              return (
                <Box
                  key={provider}
                  data-setting="item"
                  data-mark="small"
                  py={14}
                  style={index > 0 ? { borderTop: '1px solid var(--mantine-color-default-border)' } : undefined}
                >
                  <Group justify="space-between" align="center" wrap="nowrap" gap={12}>
                    <Group
                      gap={10}
                      align="flex-start"
                      wrap="nowrap"
                      flex={1}
                      miw={0}
                    >
                      <Box c={sourceNameColor(providerHidden)} mt={2} style={{ flexShrink: 0 }}>
                        <Icon size={18} />
                      </Box>
                      <Stack gap={4} miw={0}>
                        <Group gap={8} align="center" wrap="nowrap" miw={0}>
                          <Text fz="var(--font-size-base)" fw={600} c={sourceNameColor(providerHidden)}>
                            {PROVIDER_LABELS[provider]}
                          </Text>
                          <AccountStatusPill state={pillState} t={t} />
                          {providerHidden && <HiddenSourceBadge t={t} />}
                        </Group>
                        <Text fz="var(--font-size-sm)" c="dimmed" lh={1.5}>
                          {t(`settings.accounts.necessity.${provider}`)}
                        </Text>
                      </Stack>
                    </Group>

                    <Group gap={8} align="center" wrap="nowrap" style={{ flexShrink: 0 }}>
                      <AtComputer as="nothing">
                        {loggedIn === false && (
                          <AppButton
                            variant="default"
                            size="xs"
                            leftSection={<LogIn size={13} />}
                            loading={busy}
                            onClick={() => { void account.login(provider); }}
                          >
                            {t('settings.accounts.login')}
                          </AppButton>
                        )}

                        <RowMenu
                          busy={busy}
                          onLogout={loggedIn === true ? () => setConfirmLogout(provider) : undefined}
                          onReset={() => setConfirmReset(provider)}
                          t={t}
                        />
                      </AtComputer>

                      <VisibilityToggle
                        label={PROVIDER_LABELS[provider]}
                        checked={!providerHidden}
                        blocked={blocked}
                        busy={sources.busy}
                        onToggle={() => sources.toggleProvider(provider)}
                        t={t}
                      />
                    </Group>
                  </Group>
                </Box>
              );
            })}
          </Stack>

          <GroupHeader label={t('settings.accounts.temporaryChat.group')} />
          <SettingRow
            label={t('settings.accounts.temporaryChat.title')}
            hint={t('settings.accounts.temporaryChat.hint')}
            alignStart
            control={
              <ToggleSwitch
                aria-label={t('settings.accounts.temporaryChat.title')}
                checked={account.oneShotTemporaryChat}
                onChange={() => { void account.toggleOneShotTemporaryChat(); }}
              />
            }
          />

          <GroupHeader label={t('settings.accounts.fallback.group')} />
          <SettingRow
            label={t('settings.accounts.fallback.title')}
            hint={t('settings.accounts.fallback.hint')}
            alignStart
            control={
              <ToggleSwitch
                aria-label={t('settings.accounts.fallback.title')}
                checked={account.providerFallback}
                onChange={() => { void account.toggleProviderFallback(); }}
              />
            }
          />
        </SectionCard>
      </SearchSection>

      <WebDialog
        open={confirmLogout !== null}
        title={fillTemplate(t('settings.accounts.logout.confirm.title'), { provider: confirmLabel })}
        description={fillTemplate(t('settings.accounts.logout.confirm.detail'), { provider: confirmLabel })}
        confirmText={t('settings.accounts.logout')}
        cancelText={t('dialog.cancel')}
        danger
        onConfirm={() => {
          const provider = confirmLogout;
          setConfirmLogout(null);
          if (provider) void account.logout(provider);
        }}
        onCancel={() => setConfirmLogout(null)}
      />

      <WebDialog
        open={confirmReset !== null}
        title={fillTemplate(t('settings.accounts.reset.confirm.title'), { provider: resetLabel })}
        description={fillTemplate(t(resetDetailKey), { provider: resetLabel })}
        confirmText={t('settings.accounts.reset')}
        cancelText={t('dialog.cancel')}
        danger
        onConfirm={() => {
          const provider = confirmReset;
          setConfirmReset(null);
          if (provider) void account.clearData(provider);
        }}
        onCancel={() => setConfirmReset(null)}
      />
    </Box>
  );
};
