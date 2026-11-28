import React, { useEffect, useState } from 'react';
import { Menu as MMenu, Stack, Text } from '@mantine/core';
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
import { GITHUB_ISSUES_URL, GITHUB_RELEASES_URL, howItWorksUrl } from '../config/projectLinks';
import { ShortcutHint } from './ShortcutHint';
import { SidebarActionRow } from './SidebarActionRow';
import { ToolbarIconButton } from './PanelToolbar';

/*
 * The sidebar foot is "me and this app", as ChatGPT's, Claude's, Gemini's and Perplexity's are: a
 * button that opens a menu upwards. Yobi has no account, so the button is Settings itself and the
 * menu leads with whatever needs the user (a secret that no longer decrypts, an update), in words
 * rather than as a bare dot; then Settings with its key, the two things people change most often
 * without wanting the whole Settings page (appearance, language) each with its current value under
 * its name, and the things one rarely needs but must be able to find (help, the log, About).
 */

/** The three modes the menu offers directly; every named theme is one click on, on the Appearance page. */
const MENU_THEME_MODES = ['auto', 'light', 'dark'] as const satisfies readonly ThemePreference[];

const THEME_MODE_ICON: Record<(typeof MENU_THEME_MODES)[number], LucideIcon> = { auto: Monitor, light: Sun, dark: Moon };

const ICON = 14;

const CHECK_MARK = <Check size={13} color="var(--mantine-color-accent-text)" />;

/** Mantine's own check column is dropped: the check is drawn on the right, as `MenuChoiceItem`'s rows. */
const HIDE_INDICATOR = { itemIndicator: { display: 'none' } } as const;

export type MenuStatusTone = 'error' | 'warning';

export interface MenuStatus {
  id: 'secrets' | 'update';
  tone: MenuStatusTone;
  label: string;
}

/**
 * What the menu has to tell the user before anything else, most urgent first: a secret that no
 * longer decrypts (a dead bot token is breaking things now), then an update. The same two the
 * sidebar foot's dot marks (`useSettingsAlert`), here said in words.
 */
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

/** A row with its current value under its name, as Perplexity's Appearance · System (Dark). */
const ValueLabel: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <Stack gap={0}>
    <Text inherit>{label}</Text>
    <Text fz="var(--font-size-xs)" c="var(--text-muted)" lh={1.4}>{value}</Text>
  </Stack>
);

/** Drops a hover preview when the Appearance submenu closes some other way than the pointer leaving it. */
const ClearThemePreviewOnClose: React.FC = () => {
  const previewTheme = useThemeStore((s) => s.previewTheme);
  useEffect(() => () => previewTheme(null), [previewTheme]);
  return null;
};

/** A link that leaves the app: the arrow says so, as Claude's Get API key ↗. */
const EXTERNAL_MARK = <ArrowUpRight size={12} color="var(--text-muted)" aria-hidden />;

interface SettingsMenuDropdownProps {
  /** Version of this build, fetched when the menu first opens; empty until then. */
  version: string;
}

function openExternal(url: string): void {
  void window.electronAPI.openExternalUrl(url);
}

/** The menu's rows; the submenus open to the right, the sidebar being at the window's left edge. */
export const SettingsMenuDropdown: React.FC<SettingsMenuDropdownProps> = ({ version }) => {
  const t = useI18nStore((s) => s.t);
  const { locale, availableLocales, localeTranslations, setLocale } = useI18nStore(useShallow((s) => ({
    locale: s.locale,
    availableLocales: s.availableLocales,
    localeTranslations: s.localeTranslations,
    setLocale: s.setLocale,
  })));
  const { preference, setTheme, previewTheme } = useThemeStore(useShallow((s) => ({
    preference: s.preference,
    setTheme: s.setTheme,
    previewTheme: s.previewTheme,
  })));
  const { setView, openSettingsCategory } = useAppStore(useShallow((s) => ({ setView: s.setView, openSettingsCategory: s.openSettingsCategory })));
  const statuses = useSettingsMenuStatus();
  const settingsCombo = useResolvedCombo('nav.openSettings');
  const shortcutsCombo = useResolvedCombo('nav.openShortcuts');

  const localeName = (code: string): string => {
    const name = localeTranslations[code]?.['language.name.self'];
    return typeof name === 'string' && name.trim() ? name : code;
  };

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

      <MMenu.Sub position="right-end" offset={6}>
        <MMenu.Sub.Target>
          <MMenu.Sub.Item leftSection={<Palette size={ICON} />}>
            <ValueLabel label={t('settings.group.appearance')} value={t(`settings.theme.${preference}`)} />
          </MMenu.Sub.Item>
        </MMenu.Sub.Target>
        <MMenu.Sub.Dropdown onMouseLeave={() => previewTheme(null)}>
          <ClearThemePreviewOnClose />
          {/* Hovering or focusing a mode shows it on the window, as the Appearance page's grid does;
              only a click saves it. Picking keeps the menu open: the next mode is one move away. */}
          {MENU_THEME_MODES.map((mode) => (
            <MenuChoiceItem
              key={mode}
              kind="radio"
              checked={preference === mode}
              onClick={() => setTheme(mode)}
              onMouseEnter={() => previewTheme(mode)}
              onFocus={() => previewTheme(mode)}
              icon={React.createElement(THEME_MODE_ICON[mode], { size: ICON })}
              rightSection={preference === mode ? CHECK_MARK : null}
            >
              {t(`settings.theme.${mode}`)}
            </MenuChoiceItem>
          ))}
          <MMenu.Divider />
          <MMenu.Item
            leftSection={<Palette size={ICON} />}
            onMouseEnter={() => previewTheme(null)}
            onFocus={() => previewTheme(null)}
            onClick={() => openSettingsCategory('appearance')}
          >
            {t('nav.menu.moreThemes')}
          </MMenu.Item>
        </MMenu.Sub.Dropdown>
      </MMenu.Sub>

      <MMenu.Sub position="right-end" offset={6}>
        <MMenu.Sub.Target>
          <MMenu.Sub.Item leftSection={<Languages size={ICON} />}>
            <ValueLabel label={t('settings.language')} value={localeName(locale)} />
          </MMenu.Sub.Item>
        </MMenu.Sub.Target>
        <MMenu.Sub.Dropdown mah={360} style={{ overflowY: 'auto' }}>
          {/* The check on the right, as in Appearance; no column kept for it on the left. */}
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

      <MMenu.Divider />

      <MMenu.Sub position="right-end" offset={6}>
        <MMenu.Sub.Target>
          <MMenu.Sub.Item leftSection={<CircleQuestionMark size={ICON} />}>{t('nav.menu.help')}</MMenu.Sub.Item>
        </MMenu.Sub.Target>
        <MMenu.Sub.Dropdown>
          <MMenu.Item leftSection={<BookOpen size={ICON} />} rightSection={EXTERNAL_MARK} onClick={() => openExternal(howItWorksUrl(locale))}>
            {t('about.disclosure.title')}
          </MMenu.Item>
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

// As wide as the sidebar row it opens from, as Perplexity's: any wider would run past the sidebar's edge.
const MENU_STYLES = {
  item: { fontSize: 'var(--font-size-md)' },
} as const;

interface SettingsMenuProps {
  /** `row`: the full sidebar's foot, a row as wide as the sidebar; `rail`: the folded sidebar's icon. */
  variant: 'row' | 'rail';
  /** The dot the foot wears while the menu has something to say (`useSettingsAlert`). */
  alertDot?: React.ReactNode;
}

/**
 * The sidebar foot's Settings button and its menu. Opens upwards from the row (to the right of the
 * rail), so it never covers the button it came from; Escape closes it and gives the focus back.
 */
export const SettingsMenu: React.FC<SettingsMenuProps> = ({ variant, alertDot }) => {
  const t = useI18nStore((s) => s.t);
  const [status] = useSettingsMenuStatus();
  const [version, setVersion] = useState('');
  const label = t('nav.settings');
  // The dot alone says nothing to a screen reader or to someone who cannot tell the colours apart
  // (WCAG 1.4.1): the button's name says what it marks.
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
