import React, { useEffect, useState } from 'react';
import { Stack, Text } from '@mantine/core';
import { Menu as MMenu } from './AppMenu';
import {
  ArrowUpRight, BookOpen, Bug, Check, ChevronsUpDown, CircleQuestionMark, Download, Info, KeyRound, Keyboard, Languages,
  Monitor, Moon, Palette, ScrollText, Settings, Sun, Tag, type LucideIcon,
} from 'lucide-react';
import { MenuChoiceItem } from './chat/MenuChoiceItem';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { useThemeStore } from '../store/themeStore';
import type { ThemePreference } from '../store/themeStore';
import { updateStatus, useUpdateStore } from '../store/useUpdateStore';
import { secretFailureCategory, useSecretHealthStore } from '../store/secretHealthStore';
import { useResolvedCombo } from '../store/shortcutStore';
import { fillTemplate } from '../../../shared/fillTemplate';
import { previewOn } from '../utils/hoverPreview';
import { GITHUB_ISSUES_URL, GITHUB_RELEASES_URL, howItWorksUrl } from '../config/projectLinks';
import { ShortcutHint } from './ShortcutHint';
import { SidebarActionRow } from './SidebarActionRow';
import { ToolbarIconButton } from './PanelToolbar';

const MENU_THEME_MODES = ['auto', 'light', 'dark'] as const satisfies readonly ThemePreference[];

const THEME_MODE_ICON: Record<(typeof MENU_THEME_MODES)[number], LucideIcon> = { auto: Monitor, light: Sun, dark: Moon };

const ICON = 14;

const CHECK_MARK = <Check size={13} color="var(--mantine-color-accent-text)" />;

const HIDE_INDICATOR = { itemIndicator: { display: 'none' } } as const;

export type MenuStatusTone = 'error' | 'warning';

export interface MenuStatus {
  id: 'secrets' | 'update';
  tone: MenuStatusTone;
  label: string;
}

export function useSettingsMenuStatus(): MenuStatus[] {
  const t = useI18nStore((s) => s.t);
  const secretsBroken = useSecretHealthStore((s) => s.failures.length > 0);
  const update = useUpdateStore(useShallow((s) => ({
    status: updateStatus(s),
    version: s.newVersion ?? '',
  })));
  const items: MenuStatus[] = [];
  if (secretsBroken) items.push({ id: 'secrets', tone: 'error', label: t('secret.notify.title') });
  const updateKey = { ready: 'settings.update.ready', downloading: 'settings.update.downloading', available: 'settings.update.available' } as const;
  if (update.status === 'ready' || update.status === 'downloading' || update.status === 'available') {
    items.push({ id: 'update', tone: 'warning', label: fillTemplate(t(updateKey[update.status]), { version: update.version }) });
  }
  return items;
}

const ValueLabel: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <Stack gap={0}>
    <Text inherit>{label}</Text>
    <Text fz="var(--font-size-xs)" c="var(--text-muted)" lh={1.4}>{value}</Text>
  </Stack>
);

const ClearThemePreviewOnClose: React.FC = () => {
  const previewTheme = useThemeStore((s) => s.previewTheme);
  useEffect(() => () => previewTheme(null), [previewTheme]);
  return null;
};

export const AppearanceSub: React.FC<{ onMore?: () => void }> = ({ onMore }) => {
  const t = useI18nStore((s) => s.t);
  const { preference, setTheme, previewTheme } = useThemeStore(useShallow((s) => ({
    preference: s.preference,
    setTheme: s.setTheme,
    previewTheme: s.previewTheme,
  })));
  return (
    <MMenu.Sub position="right-end" offset={6}>
      <MMenu.Sub.Target>
        <MMenu.Sub.Item leftSection={<Palette size={ICON} />}>
          <ValueLabel label={t('settings.group.appearance')} value={t(`settings.theme.${preference}`)} />
        </MMenu.Sub.Item>
      </MMenu.Sub.Target>
      <MMenu.Sub.Dropdown onMouseLeave={() => previewTheme(null)}>
        <ClearThemePreviewOnClose />
        {}
        {MENU_THEME_MODES.map((mode) => (
          <MenuChoiceItem
            key={mode}
            kind="radio"
            checked={preference === mode}
            onClick={() => setTheme(mode)}
            {...previewOn(() => previewTheme(mode))}
            icon={React.createElement(THEME_MODE_ICON[mode], { size: ICON })}
            rightSection={preference === mode ? CHECK_MARK : null}
          >
            {t(`settings.theme.${mode}`)}
          </MenuChoiceItem>
        ))}
        {onMore && (
          <>
            <MMenu.Divider />
            <MMenu.Item
              leftSection={<Palette size={ICON} />}
              {...previewOn(() => previewTheme(null))}
              onClick={onMore}
            >
              {t('nav.menu.moreThemes')}
            </MMenu.Item>
          </>
        )}
      </MMenu.Sub.Dropdown>
    </MMenu.Sub>
  );
};

export function useLocaleName(): (code: string) => string {
  const localeTranslations = useI18nStore((s) => s.localeTranslations);
  return (code) => {
    const name = localeTranslations[code]?.['language.name.self'];
    return typeof name === 'string' && name.trim() ? name : code;
  };
}

export const LanguageSub: React.FC = () => {
  const t = useI18nStore((s) => s.t);
  const { locale, availableLocales, setLocale } = useI18nStore(useShallow((s) => ({
    locale: s.locale,
    availableLocales: s.availableLocales,
    setLocale: s.setLocale,
  })));
  const localeName = useLocaleName();
  return (
    <MMenu.Sub position="right-end" offset={6}>
      <MMenu.Sub.Target>
        <MMenu.Sub.Item leftSection={<Languages size={ICON} />}>
          <ValueLabel label={t('settings.language')} value={localeName(locale)} />
        </MMenu.Sub.Item>
      </MMenu.Sub.Target>
      <MMenu.Sub.Dropdown mah={360} style={{ overflowY: 'auto' }}>
        {}
        {availableLocales.map((code) => (
          <MMenu.RadioItem
            key={code}
            value={code}
            lang={code}
            checked={locale === code}
            onClick={() => { void setLocale(code); }}
            closeMenuOnClick
            styles={HIDE_INDICATOR}
            rightSection={locale === code ? CHECK_MARK : null}
          >
            {localeName(code)}
          </MMenu.RadioItem>
        ))}
      </MMenu.Sub.Dropdown>
    </MMenu.Sub>
  );
};

const EXTERNAL_MARK = <ArrowUpRight size={12} color="var(--text-muted)" aria-hidden />;

interface SettingsMenuDropdownProps {
  version: string;
}

function openExternal(url: string): void {
  void window.electronAPI.openExternalUrl(url);
}

export const HowItWorksItem: React.FC = () => {
  const t = useI18nStore((s) => s.t);
  const locale = useI18nStore((s) => s.locale);
  return (
    <MMenu.Item leftSection={<BookOpen size={ICON} />} rightSection={EXTERNAL_MARK} onClick={() => openExternal(howItWorksUrl(locale))}>
      {t('about.disclosure.title')}
    </MMenu.Item>
  );
};

export const SettingsMenuDropdown: React.FC<SettingsMenuDropdownProps> = ({ version }) => {
  const t = useI18nStore((s) => s.t);
  const { setView, openSettingsCategory } = useAppStore(useShallow((s) => ({ setView: s.setView, openSettingsCategory: s.openSettingsCategory })));
  const statuses = useSettingsMenuStatus();
  const settingsCombo = useResolvedCombo('nav.openSettings');
  const shortcutsCombo = useResolvedCombo('nav.openShortcuts');

  const statusIcon: Record<MenuStatus['id'], LucideIcon> = { secrets: KeyRound, update: Download };
  const runStatus = (id: MenuStatus['id']): void => {
    if (id === 'secrets') openSettingsCategory(secretFailureCategory());
    else setView('about');
  };

  return (
    <>
      {statuses.map((status) => {
        const Icon = statusIcon[status.id];
        return (
          <MMenu.Item
            key={status.id}
            data-status={status.tone}
            leftSection={<Icon size={ICON} color={`var(--${status.tone}-text)`} />}
            onClick={() => runStatus(status.id)}
          >
            <Text inherit c={`var(--${status.tone}-text)`} style={{ whiteSpace: 'normal' }}>{status.label}</Text>
          </MMenu.Item>
        );
      })}
      {statuses.length > 0 && <MMenu.Divider />}

      <MMenu.Item leftSection={<Settings size={ICON} />} rightSection={<ShortcutHint combo={settingsCombo} />} onClick={() => setView('settings')}>
        {t('nav.settings')}
      </MMenu.Item>

      <MMenu.Divider />

      <AppearanceSub onMore={() => openSettingsCategory('appearance')} />

      <LanguageSub />

      <MMenu.Divider />

      <MMenu.Sub position="right-end" offset={6}>
        <MMenu.Sub.Target>
          <MMenu.Sub.Item leftSection={<CircleQuestionMark size={ICON} />}>{t('nav.menu.help')}</MMenu.Sub.Item>
        </MMenu.Sub.Target>
        <MMenu.Sub.Dropdown>
          <HowItWorksItem />
          <MMenu.Item leftSection={<Keyboard size={ICON} />} rightSection={<ShortcutHint combo={shortcutsCombo} />} onClick={() => openSettingsCategory('shortcuts')}>
            {t('settings.group.shortcuts')}
          </MMenu.Item>
          <MMenu.Item leftSection={<ScrollText size={ICON} />} onClick={() => setView('logs')}>
            {t('nav.logs')}
          </MMenu.Item>
          <MMenu.Divider />
          <MMenu.Item leftSection={<Tag size={ICON} />} rightSection={EXTERNAL_MARK} onClick={() => openExternal(GITHUB_RELEASES_URL)}>
            {t('nav.menu.releaseNotes')}
          </MMenu.Item>
          <MMenu.Item leftSection={<Bug size={ICON} />} rightSection={EXTERNAL_MARK} onClick={() => openExternal(GITHUB_ISSUES_URL)}>
            {t('about.reportIssue')}
          </MMenu.Item>
        </MMenu.Sub.Dropdown>
      </MMenu.Sub>

      <MMenu.Item leftSection={<Info size={ICON} />} onClick={() => setView('about')}>
        {version ? <ValueLabel label={t('nav.menu.about')} value={`v${version}`} /> : t('nav.menu.about')}
      </MMenu.Item>
    </>
  );
};

export const MENU_STYLES = {
  item: { fontSize: 'var(--font-size-md)' },
} as const;

interface SettingsMenuProps {
  variant: 'row' | 'rail';
  alertDot?: React.ReactNode;
}

export const SettingsMenu: React.FC<SettingsMenuProps> = ({ variant, alertDot }) => {
  const t = useI18nStore((s) => s.t);
  const [status] = useSettingsMenuStatus();
  const [version, setVersion] = useState('');
  const label = t('nav.settings');
  const name = status ? fillTemplate(t('nav.menu.withStatus'), { label, status: status.label }) : label;

  const onOpen = (): void => {
    if (version) return;
    window.electronAPI.getAppVersion().then(setVersion).catch(() => {});
  };

  return (
    <MMenu
      position={variant === 'row' ? 'top-start' : 'right-end'}
      offset={variant === 'row' ? 6 : 8}
      width={variant === 'row' ? 'target' : 260}
      withinPortal
      shadow="md"
      styles={MENU_STYLES}
      onOpen={onOpen}
    >
      <MMenu.Target>
        {variant === 'row'
          ? (
            <SidebarActionRow
              icon={Settings}
              label={label}
              aria-label={name}
              end={<>{alertDot}<ChevronsUpDown size={14} aria-hidden /></>}
            />
          )
          : <ToolbarIconButton icon={Settings} label={name} onClick={() => undefined} />}
      </MMenu.Target>
      <MMenu.Dropdown>
        <SettingsMenuDropdown version={version} />
      </MMenu.Dropdown>
    </MMenu>
  );
};
