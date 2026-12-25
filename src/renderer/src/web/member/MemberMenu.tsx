import React from 'react';
import { Box } from '@mantine/core';
import { ChevronsUpDown, CircleUserRound, LogOut, Settings } from 'lucide-react';
import { Menu } from '../../components/AppMenu';
import { ToolbarIconButton } from '../../components/PanelToolbar';
import { AppearanceSub, HowItWorksItem, LanguageSub, MENU_STYLES } from '../../components/SettingsMenu';
import { SidebarActionRow } from '../../components/SidebarActionRow';
import { SIDEBAR_EDGE, SIDEBAR_FOOT_STYLE } from '../../components/ViewNav';
import { useAppStore } from '../../store/appStore';
import { useI18nStore } from '../../store/i18nStore';

interface MemberMenuProps {
  name: string;
  variant: 'row' | 'icon';
  onSignOut: () => void;
}

export function MemberMenu({ name, variant, onSignOut }: MemberMenuProps): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const row = variant === 'row';
  const menu = (
    <Menu position={row ? 'top-start' : 'right-end'} offset={row ? 6 : 8} width={row ? 'target' : 260} withinPortal shadow="md" styles={MENU_STYLES}>
      <Menu.Target>
        {row
          ? <SidebarActionRow icon={CircleUserRound} label={name} end={<ChevronsUpDown size={14} aria-hidden />} />
          : <ToolbarIconButton icon={CircleUserRound} label={name} onClick={() => undefined} />}
      </Menu.Target>
      <Menu.Dropdown title={name}>
        <Menu.Item leftSection={<Settings size={14} />} onClick={() => useAppStore.getState().setView('settings')}>{t('nav.settings')}</Menu.Item>
        <Menu.Divider />
        <AppearanceSub onMore={() => useAppStore.getState().openSettingsCategory('appearance')} />
        <LanguageSub />
        <Menu.Divider />
        <HowItWorksItem />
        <Menu.Divider />
        <Menu.Item leftSection={<LogOut size={14} />} onClick={onSignOut}>{t('web.signOut')}</Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
  return row ? <Box px={SIDEBAR_EDGE} py={8} style={SIDEBAR_FOOT_STYLE}>{menu}</Box> : menu;
}
