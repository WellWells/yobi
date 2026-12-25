import React from 'react';
import { ActionIcon, Box, Group, Stack, Text } from '@mantine/core';
import { Menu } from '../../../../components/AppMenu';
import { EllipsisVertical, LogIn, LogOut, Pencil, Trash } from 'lucide-react';
import { AppButton } from '../../../../components/AppButton';
import { AppTextInput } from '../../../../components/AppTextInput';
import { DangerMenuItem } from '../../../../components/DangerMenuItem';
import { SettingRow } from '../../../../components/SettingRow';
import { ToggleSwitch } from '../../../../components/ToggleSwitch';
import { Z_POPOVER } from '../../../../config/zLayers';
import { isComposingKey } from '../../../../utils/imeKeys';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import type { LineAccountView } from '../../../../../../shared/types';
import { lineAccountName } from '../../../../utils/lineAccountName';

type T = (key: string) => string;

export interface Renaming {
  id: string;
  label: string;
}

export function copying(a: LineAccountView): boolean {
  return a.kind === 'native' && a.sync?.copying === true;
}

function hhmm(ms: number): string {
  return new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function endedLine(a: LineAccountView, t: T, now: number): string {
  if (a.signedOut || a.autoRelogin !== true) return t('settings.lineAccounts.signedOutByLine');
  if (a.reloginAt !== undefined && a.reloginAt > now) return fillTemplate(t('settings.lineAccounts.endedReloginAt'), { time: hhmm(a.reloginAt) });
  return t('settings.lineAccounts.endedRelogin');
}

export function syncLine(a: LineAccountView, t: T, now = Date.now()): string {
  if (copying(a)) return t('settings.lineAccounts.copying');
  if (a.sync?.ended) return endedLine(a, t, now);
  if (a.signedOut) return t('settings.lineAccounts.signedOut');
  if (!a.sync) return '';
  const synced = a.sync.lastOkAt ? fillTemplate(t('settings.lineAccounts.syncedAt'), { time: hhmm(a.sync.lastOkAt) }) : '';
  const live = a.sync.failing ? t('settings.lineAccounts.failing') : a.sync.running ? t('settings.lineAccounts.live') : '';
  return [synced, live].filter(Boolean).join(' · ');
}

function statusOf(a: LineAccountView, t: T): string {
  const who = a.kind === 'pc' ? a.name : [a.label ? a.name : '', a.email].filter(Boolean).join(' · ');
  return [who, syncLine(a, t)].filter(Boolean).join(' · ');
}

export const PC_OFF_ROW: LineAccountView = {
  id: 'pc', kind: 'pc', handle: 'pc', label: '', name: '', email: '', signedOut: false, conflict: false, bot: false,
};

interface Props {
  account: LineAccountView;
  pcOff?: boolean;
  onPcSwitch?: (on: boolean) => void;
  busy: string | null;
  renaming: Renaming | null;
  setRenaming: React.Dispatch<React.SetStateAction<Renaming | null>>;
  onSaveLabel: () => void;
  onSignIn: () => void;
  onLogout: (account: LineAccountView) => void;
  onDeleteHistory: (account: LineAccountView) => void;
  onRelogin: (account: LineAccountView) => void;
  t: T;
}

export const LineAccountsRow: React.FC<Props> = ({
  account: a, pcOff = false, onPcSwitch, busy, renaming, setRenaming, onSaveLabel, onSignIn, onLogout, onDeleteHistory, onRelogin, t,
}) => {
  const name = lineAccountName(a, t);
  const ended = a.sync?.ended === true;
  const status = pcOff ? t('settings.lineAccounts.pcOff') : statusOf(a, t);
  return (
    <Box py={8} style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}>
      <Group justify="space-between" align="center" wrap="nowrap" gap={12}>
        <Stack gap={2} miw={0} flex={1}>
          <Text fz="var(--font-size-sm)" fw={600} c="var(--mantine-color-default-color)">{name}</Text>
          {status && <Text fz="xs" c={ended ? 'var(--warning-text)' : 'dimmed'} lh={1.5}>{status}</Text>}
        </Stack>
        <Group gap={6} wrap="nowrap" style={{ flexShrink: 0 }}>
          {ended && (
            <AppButton size="compact-xs" variant="default" leftSection={<LogIn size={12} />} onClick={onSignIn}>
              {t('settings.lineAccounts.signInAgain')}
            </AppButton>
          )}
          {a.kind === 'pc' && onPcSwitch && (
            <ToggleSwitch
              size="sm"
              aria-label={fillTemplate(t('settings.lineAccounts.pcSwitch.aria'), { name })}
              checked={!pcOff}
              disabled={busy !== null}
              onChange={() => onPcSwitch(pcOff)}
            />
          )}
          {!pcOff && <Menu position="bottom-end" withinPortal zIndex={Z_POPOVER}>
            <Menu.Target>
              <ActionIcon variant="subtle" size={30} aria-label={fillTemplate(t('settings.lineAccounts.more'), { name })}>
                <EllipsisVertical size={15} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<Pencil size={14} />} onClick={() => setRenaming({ id: a.id, label: a.label })}>
                {t('settings.lineAccounts.rename')}
              </Menu.Item>
              {a.kind === 'native' && !a.signedOut && (
                <DangerMenuItem leftSection={<LogOut size={14} />} onClick={() => onLogout(a)}>
                  {t('settings.lineAccounts.logout')}
                </DangerMenuItem>
              )}
              {a.kind === 'native' && a.signedOut && (
                <DangerMenuItem leftSection={<Trash size={14} />} onClick={() => onDeleteHistory(a)}>
                  {t('settings.lineAccounts.deleteHistory')}
                </DangerMenuItem>
              )}
            </Menu.Dropdown>
          </Menu>}
        </Group>
      </Group>
      {}
      {a.kind === 'native' && !a.signedOut && a.autoRelogin !== undefined && (
        <Box mt={8} ml={2} pl={12} style={{ borderLeft: '2px solid var(--mantine-color-default-border)' }}>
          <SettingRow
            sub
            label={t('settings.lineAccounts.autoRelogin')}
            hint={t('settings.lineAccounts.autoRelogin.hint')}
            control={(
              <ToggleSwitch
                size="sm"
                aria-label={fillTemplate(t('settings.lineAccounts.autoRelogin.aria'), { name })}
                checked={a.autoRelogin === true}
                disabled={busy !== null}
                onChange={() => onRelogin(a)}
              />
            )}
          />
        </Box>
      )}
      {renaming?.id === a.id && (
        <Group gap="xs" mt={6} wrap="nowrap">
          <AppTextInput
            aria-label={t('settings.lineAccounts.rename')}
            placeholder={t('settings.lineAccounts.rename.placeholder')}
            value={renaming.label}
            onChange={(e) => {
              const label = e.target.value;
              setRenaming((open) => (open ? { ...open, label } : open));
            }}
            onKeyDown={(e) => { if (!isComposingKey(e.nativeEvent) && e.key === 'Enter') onSaveLabel(); }}
            size="sm"
            style={{ flex: 1 }}
          />
          <AppButton variant="default" size="sm" onClick={() => setRenaming(null)}>{t('settings.lineAccounts.cancel')}</AppButton>
          <AppButton size="sm" loading={busy === `label:${a.id}`} onClick={onSaveLabel}>{t('settings.lineAccounts.save')}</AppButton>
        </Group>
      )}
    </Box>
  );
};
