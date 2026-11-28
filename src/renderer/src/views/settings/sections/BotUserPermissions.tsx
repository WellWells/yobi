import React, { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Chip, Group, Menu, Pill, Stack, Text, Tooltip } from '@mantine/core';
import type { MenuProps } from '@mantine/core';
import { Plus, Search, Unlink } from 'lucide-react';
import { AppButton } from '../../../components/AppButton';
import { WebDialog } from '../../../components/WebDialog';
import { Z_POPOVER } from '../../../config/zLayers';
import { GRANT_LIMIT_KEYS, addGrant, defaultGrantMenuGroups, grantChips, grantMenuGroups, removeGrant } from './botPermissionsView';
import type { GrantItem, GrantLimit, GrantMenuGroup } from './botPermissionsView';
import type { BotAccessControls } from '../hooks/useBotAccessControls';
import type { BotGrant } from '../../../../../shared/botPermissions';
import { fillTemplate } from '../../../../../shared/fillTemplate';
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
}

/**
 * The grant list is taller than a short window: capped to the room on its side of the button, it scrolls
 * inside. Scrolling the settings page instead carries the button out of view, and the menu hides with it.
 * Only the height is set — Mantine's default `size` apply also widens the max width to the whole window.
 */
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
  /** Shown first in the row, before the chips. */
  leading?: React.ReactNode;
  t: (key: string) => string;
}

export function GrantSearch({ query, setQuery, t }: { query: string; setQuery: (value: string) => void; t: (key: string) => string }) {
  const label = t('settings.bot.perm.search');
  return <Menu.Search aria-label={label} placeholder={label} value={query} onChange={(e) => setQuery(e.currentTarget.value)} leftSection={<Search size={14} />} />;
}

export function matchesGrant(entry: { grant: string; label: string }, query: string): boolean {
  return `${entry.label} ${entry.grant}`.normalize('NFKC').toLowerCase().includes(query.trim().normalize('NFKC').toLowerCase());
}

/** A removable chip per grant and a "+ Permission" menu of what is left. */
const BotGrantEditor: React.FC<EditorProps> = ({ grants, chips, groups, onChange, leading, t }) => {
  const [query, setQuery] = useState('');
  const filtered = groups.map((group) => ({ ...group, items: group.items.filter((entry) => matchesGrant(entry, query)) })).filter((group) => group.items.length);
  return <Group gap={6} wrap="wrap" align="center">
    {leading}

    {chips.map((chip) => (
      <Tooltip
        key={chip.grant}
        label={chip.limits.length === 0 ? chip.description : (
          // Text, not tags: a tooltip inverts the colour scheme, and gray tags lose contrast on it.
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

    {groups.length > 0 && (
      <Menu onOpen={() => setQuery('')} position="bottom-start" withinPortal zIndex={Z_POPOVER} shadow="md" middlewares={GRANT_MENU_MIDDLEWARES}>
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
                  <Menu.Item key={entry.grant} onClick={() => onChange(addGrant(grants, entry.grant))}>
                    <Group gap={6} wrap="nowrap">
                      <Text fz="var(--font-size-sm)" c="var(--mantine-color-default-color)">{entry.label}</Text>
                      <LimitTags limits={ownLimits} t={t} />
                    </Group>
                    {entry.description && (
                      <Text fz="var(--font-size-xs)" c="var(--text-muted)" lh={1.4}>{entry.description}</Text>
                    )}
                  </Menu.Item>
                );
              })}
            </React.Fragment>
          ))}
        </Menu.Dropdown>
      </Menu>
    )}
  </Group>;
};

/** Top right of a paired account's row in both platforms' lists; the caller confirms before unpairing. */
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

/**
 * The owner ("me") mark is a switch, not a grant: outlined "Mark as me" while off and filled with a
 * check once on, so it never reads like the grey removable grant chips beside it.
 */
export function ownerToggleLook(isOwner: boolean): { variant: 'light' | 'outline'; labelKey: string } {
  return isOwner
    ? { variant: 'light', labelKey: 'settings.bot.perm.owner' }
    : { variant: 'outline', labelKey: 'settings.bot.perm.owner.set' };
}

const FOLLOW_GENERAL_CAP = 'default';

/**
 * This account's own download cap in place of the one for everyone (Settings › Downloader): shown
 * for an account that holds the downloader. "Default" stores nothing, so it follows that setting.
 */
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

/**
 * One paired account's extra rights, under its row in the Telegram or LINE paired list: the
 * owner ("me") toggle and the grant editor. The only editor of an account's grants; every other
 * page shows them read-only and points here.
 */
export const BotUserPermissions: React.FC<Props> = ({ access, userId, t }) => {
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

  return (
    <Stack gap={6}>
      <BotGrantEditor
        grants={grants}
        chips={chips}
        groups={groups}
        onChange={(next) => access.setGrants(userId, next)}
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

      {/* The owner is never capped; anyone who may download is, by their own cap or the one for everyone. */}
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

/**
 * What a platform's accounts are given the moment they pair (with a code, or let in), above the
 * paired list; `hint` says who that is where it is not a code. Shell and admin are never offered;
 * accounts already paired keep their own grants.
 */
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
        <Text fz="var(--font-size-sm)" fw={600} c="var(--mantine-color-default-color)">
          {t('settings.bot.perm.defaults.title')}
        </Text>
        <Text fz="var(--font-size-sm)" c="dimmed" lh={1.6}>
          {hint ?? t('settings.bot.perm.defaults.hint')}
        </Text>
      </Stack>
      <BotGrantEditor grants={grants} chips={chips} groups={groups} onChange={access.setDefaultGrants} t={t} />
      {chips.length === 0 && (
        <Text fz="var(--font-size-sm)" c="dimmed">{t('settings.bot.perm.defaults.none')}</Text>
      )}
    </Stack>
  );
};
