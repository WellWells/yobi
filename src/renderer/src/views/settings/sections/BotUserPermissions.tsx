import React, { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Chip, Group, Pill, Stack, Text, Tooltip } from '@mantine/core';
import { Menu } from '../../../components/AppMenu';
import type { MenuProps } from '@mantine/core';
import { Check, Plus, Search, Unlink } from 'lucide-react';
import { AppButton } from '../../../components/AppButton';
import { WebDialog } from '../../../components/WebDialog';
import { Z_POPOVER } from '../../../config/zLayers';
import { GRANT_LIMIT_KEYS, defaultGrantMenuGroups, grantChips, grantMenuGroups, removeGrant, toggleGrant } from './botPermissionsView';
import type { GrantItem, GrantLimit, GrantMenuGroup } from './botPermissionsView';
import type { BotAccessControls } from '../hooks/useBotAccessControls';
import type { BotGrant } from '../../../../../shared/botPermissions';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { nameForm } from '../../../../../shared/knowledgeBase';
import { BOT_DOWNLOAD_CAP_CHOICES, botDownloadCapKey, isBotDownloadCap } from '../../../../../shared/downloads';
import type { BotDownloadCap } from '../../../../../shared/downloads';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { ytdlToolsApi } from '../../../api/electronApi';
import { useShallow } from 'zustand/react/shallow';
import { useKnowledgeStore } from '../../../store/useKnowledgeStore';

interface Props {
  access: BotAccessControls;
  userId: string;
  t: (key: string) => string;
  title?: React.ReactNode;
  actions?: React.ReactNode;
}

export const GRANT_MENU_MIDDLEWARES: NonNullable<MenuProps['middlewares']> = {
  flip: true,
  shift: true,
  size: {
    padding: 12,
    apply: ({ availableHeight, elements }) => {
      elements.floating.style.maxHeight = `${Math.max(availableHeight, 160)}px`;
    },
  },
};

export const GRANT_MENU_DROPDOWN_STYLE: React.CSSProperties = { overflowY: 'auto', overscrollBehavior: 'contain' };

export const GRANT_MENU_PROPS: Partial<MenuProps> = {
  position: 'bottom-end',
  withinPortal: true,
  zIndex: Z_POPOVER,
  shadow: 'md',
  middlewares: GRANT_MENU_MIDDLEWARES,
  closeOnItemClick: false,
  checkIcon: <Check size={14} />,
};

const LimitTags: React.FC<{ limits: readonly GrantLimit[]; t: (key: string) => string }> = ({ limits, t }) => (
  <>
    {limits.map((limit) => (
      <Badge key={limit} size="xs" variant="light" color="gray" style={{ flexShrink: 0 }}>
        {t(GRANT_LIMIT_KEYS[limit])}
      </Badge>
    ))}
  </>
);

interface EditorProps {
  grants: BotGrant[];
  chips: GrantItem[];
  groups: GrantMenuGroup[];
  onChange: (next: BotGrant[]) => void;
  leading?: React.ReactNode;
  t: (key: string) => string;
}

export function GrantSearch({ query, setQuery, t }: { query: string; setQuery: (value: string) => void; t: (key: string) => string }) {
  const label = t('settings.bot.perm.search');
  return <Menu.Search aria-label={label} placeholder={label} value={query} onChange={(e) => setQuery(e.currentTarget.value)} leftSection={<Search size={14} />} />;
}

export function matchesGrant(entry: { grant: string; label: string }, query: string): boolean {
  return nameForm(`${entry.label} ${entry.grant}`).includes(nameForm(query));
}

const GrantChipRow: React.FC<Omit<EditorProps, 'groups'>> = ({ grants, chips, onChange, leading, t }) => (
  <Group gap={6} wrap="wrap" align="center">
    {leading}

    {chips.map((chip) => (
      <Tooltip
        key={chip.grant}
        label={chip.limits.length === 0 ? chip.description : (
          <Stack gap={2}>
            <Text inherit>{chip.description}</Text>
            <Text inherit fw={600}>{chip.limits.map((limit) => t(GRANT_LIMIT_KEYS[limit])).join(' · ')}</Text>
          </Stack>
        )}
        position="top"
        multiline
        maw={280}
      >
        <Pill
          size="sm"
          radius="sm"
          withRemoveButton
          onRemove={() => onChange(removeGrant(grants, chip.grant))}
          removeButtonProps={{
            'aria-label': fillTemplate(t('settings.bot.perm.remove'), { name: chip.label }),
            'aria-hidden': false,
            tabIndex: 0,
          }}
        >
          {chip.label}
        </Pill>
      </Tooltip>
    ))}
  </Group>
);

const BotGrantMenu: React.FC<Pick<EditorProps, 'grants' | 'groups' | 'onChange' | 't'>> = ({ grants, groups, onChange, t }) => {
  const [query, setQuery] = useState('');
  const filtered = groups.map((group) => ({ ...group, items: group.items.filter((entry) => matchesGrant(entry, query)) })).filter((group) => group.items.length);
  if (groups.length === 0) return null;
  return (
      <Menu {...GRANT_MENU_PROPS} onOpen={() => setQuery('')}>
        <Menu.Target>
          <Button variant="subtle" size="compact-xs" leftSection={<Plus size={12} />}>
            {t('settings.bot.perm.add')}
          </Button>
        </Menu.Target>
        <Menu.Dropdown maw={340} style={GRANT_MENU_DROPDOWN_STYLE}>
          <GrantSearch query={query} setQuery={setQuery} t={t} />
          {filtered.length === 0 && <Menu.Label>{t('settings.bot.perm.noMatch')}</Menu.Label>}
          {filtered.map((group, index) => (
            <React.Fragment key={group.key}>
              {index > 0 && <Menu.Divider />}
              <Menu.Label>
                <Group gap={6} wrap="nowrap">
                  {group.label}
                  <LimitTags limits={group.limits} t={t} />
                </Group>
              </Menu.Label>
              {group.items.map((entry) => {
                const ownLimits = entry.limits.filter((limit) => !group.limits.includes(limit));
                return (
                  <Menu.CheckboxItem
                    key={entry.grant}
                    checked={entry.checked}
                    disabled={entry.covered}
                    onChange={(checked) => onChange(toggleGrant(grants, entry.grant, checked))}
                  >
                    <Group gap={6} wrap="nowrap">
                      <Text fz="var(--font-size-sm)" c="var(--mantine-color-default-color)">{entry.label}</Text>
                      <LimitTags limits={ownLimits} t={t} />
                    </Group>
                    {entry.description && (
                      <Text fz="var(--font-size-xs)" c="var(--text-muted)" lh={1.4}>{entry.description}</Text>
                    )}
                  </Menu.CheckboxItem>
                );
              })}
            </React.Fragment>
          ))}
        </Menu.Dropdown>
      </Menu>
  );
};

export const GrantRowHeader: React.FC<{ title: React.ReactNode; menu: React.ReactNode; actions?: React.ReactNode }> = ({ title, menu, actions }) => (
  <Group justify="space-between" align="center" gap={8} wrap="nowrap">
    {title}
    <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
      {menu}
      {actions}
    </Group>
  </Group>
);

export const UnpairButton: React.FC<{ label: string; onClick: () => void }> = ({ label, onClick }) => (
  <AppButton
    variant="subtle"
    color="gray"
    size="compact-xs"
    leftSection={<Unlink size={12} />}
    onClick={onClick}
    style={{ flexShrink: 0 }}
  >
    {label}
  </AppButton>
);

export function ownerToggleLook(isOwner: boolean): { variant: 'light' | 'outline'; labelKey: string } {
  return isOwner
    ? { variant: 'light', labelKey: 'settings.bot.perm.owner' }
    : { variant: 'outline', labelKey: 'settings.bot.perm.owner.set' };
}

const FOLLOW_GENERAL_CAP = 'default';

const BotUserDownloadCap: React.FC<{ platform: string; userId: string; t: (key: string) => string }> = ({ platform, userId, t }) => {
  const [caps, setCaps] = useState<Record<string, BotDownloadCap> | null>(null);
  useEffect(() => { void ytdlToolsApi.getBotUserDownloadCaps().then(setCaps); }, []);
  if (!caps) return null;
  const label = t('settings.bot.perm.downloadCap');
  return (
    <Group gap={8} wrap="wrap" align="center">
      <Text fz="var(--font-size-sm)" c="var(--text-muted)">{label}</Text>
      <SelectDropdown
        aria-label={label}
        size="xs"
        w={150}
        value={caps[botDownloadCapKey(platform, userId)] ?? FOLLOW_GENERAL_CAP}
        options={[
          { value: FOLLOW_GENERAL_CAP, label: t('settings.bot.perm.downloadCap.default') },
          ...BOT_DOWNLOAD_CAP_CHOICES.map((choice) => ({ value: choice, label: t(`settings.ytdl.botCap.${choice}`) })),
        ]}
        onChange={(value) => {
          const cap = isBotDownloadCap(value) ? value : value === FOLLOW_GENERAL_CAP ? null : undefined;
          if (cap !== undefined) void ytdlToolsApi.setBotUserDownloadCap({ platform, userId, cap }).then(setCaps);
        }}
      />
    </Group>
  );
};

export const BotUserPermissions: React.FC<Props> = ({ access, userId, t, title, actions }) => {
  const [confirmOwner, setConfirmOwner] = useState(false);
  const grants = access.grantsFor(userId);
  const isOwner = access.isOwner(userId);
  const bases = useKnowledgeStore(useShallow((s) => s.bases));
  const knowledge = useMemo(() => bases.map((kb) => ({ id: kb.id, name: kb.name })), [bases]);
  const view = useMemo(
    () => ({ platform: access.platform, isOwner, connectors: access.connectors, knowledge, t }),
    [access.platform, isOwner, access.connectors, knowledge, t],
  );
  const chips = useMemo(() => grantChips(grants, view), [grants, view]);
  const groups = useMemo(() => grantMenuGroups(grants, view), [grants, view]);
  const ownerLook = ownerToggleLook(isOwner);

  const onChange = (next: BotGrant[]): void => access.setGrants(userId, next);

  return (
    <Stack gap={6}>
      <GrantRowHeader title={title} menu={<BotGrantMenu grants={grants} groups={groups} onChange={onChange} t={t} />} actions={actions} />
      <GrantChipRow
        grants={grants}
        chips={chips}
        onChange={onChange}
        t={t}
        leading={(
          <Chip
            size="xs"
            variant={ownerLook.variant}
            checked={isOwner}
            disabled={!access.ownerKnown}
            onChange={(checked) => {
              if (checked) setConfirmOwner(true);
              else access.setOwner(userId, false);
            }}
          >
            {t(ownerLook.labelKey)}
          </Chip>
        )}
      />

      {}
      {!isOwner && grants.includes('download') && <BotUserDownloadCap platform={access.platform} userId={userId} t={t} />}

      {isOwner && (
        <Text fz="var(--font-size-sm)" c="dimmed">{t('settings.bot.perm.owner.summary')}</Text>
      )}
      {!isOwner && chips.length === 0 && (
        <Text fz="var(--font-size-sm)" c="dimmed">{t('settings.bot.perm.none')}</Text>
      )}

      <WebDialog
        open={confirmOwner}
        title={t('settings.bot.perm.owner.confirm.title')}
        description={t('settings.bot.perm.owner.confirm.detail')}
        confirmText={t('settings.bot.perm.owner.confirm.ok')}
        cancelText={t('dialog.cancel')}
        onConfirm={() => {
          setConfirmOwner(false);
          access.setOwner(userId, true);
        }}
        onCancel={() => setConfirmOwner(false)}
      />
    </Stack>
  );
};

export const BotDefaultGrants: React.FC<{ access: BotAccessControls; t: (key: string) => string; hint?: string }> = ({ access, t, hint }) => {
  const grants = access.defaultGrants;
  const view = useMemo(
    () => ({ platform: access.platform, isOwner: false, connectors: access.connectors, t }),
    [access.platform, access.connectors, t],
  );
  const chips = useMemo(() => grantChips(grants, view), [grants, view]);
  const groups = useMemo(() => defaultGrantMenuGroups(grants, view), [grants, view]);

  return (
    <Stack gap={6}>
      <Stack gap={2}>
        <GrantRowHeader
          title={(
            <Text fz="var(--font-size-sm)" fw={600} c="var(--mantine-color-default-color)">
              {t('settings.bot.perm.defaults.title')}
            </Text>
          )}
          menu={<BotGrantMenu grants={grants} groups={groups} onChange={access.setDefaultGrants} t={t} />}
        />
        <Text fz="var(--font-size-sm)" c="dimmed" lh={1.6}>
          {hint ?? t('settings.bot.perm.defaults.hint')}
        </Text>
      </Stack>
      <GrantChipRow grants={grants} chips={chips} onChange={access.setDefaultGrants} t={t} />
      {chips.length === 0 && (
        <Text fz="var(--font-size-sm)" c="dimmed">{t('settings.bot.perm.defaults.none')}</Text>
      )}
    </Stack>
  );
};
