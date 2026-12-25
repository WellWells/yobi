import React from 'react';
import { ActionIcon, Box, Group } from '@mantine/core';
import { Search, Settings, type LucideIcon } from 'lucide-react';
import { useHandheld } from '../hooks/useHandheld';
import { useAppStore } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { fillTemplate } from '../../../shared/fillTemplate';
import { AppButton } from './AppButton';
import { ROUND_BUTTON, ROUND_FILL, ToolbarButtonLookProvider, ToolbarIconButton } from './PanelToolbar';
import { useSettingsMenuStatus } from './SettingsMenu';
import { AlertDot, SettingsFooter, useSettingsAlert } from './ViewNav';

interface SidebarFootProps {
  action: { icon: LucideIcon; label: string; onClick: () => void };
  search: { label: string; onClick: () => void };
  selecting: boolean;
  own?: { row: React.ReactNode; button: React.ReactNode };
}

export const SidebarFoot: React.FC<SidebarFootProps> = ({ selecting, own, ...dock }) => {
  const handheld = useHandheld();
  if (!handheld) return own ? own.row : <SettingsFooter />;
  return selecting ? null : <SidebarDock {...dock} lead={own ? own.button : <DockSettings />} />;
};

const DockSettings: React.FC = () => {
  const t = useI18nStore((s) => s.t);
  const setView = useAppStore((s) => s.setView);
  const alert = useSettingsAlert();
  const [status] = useSettingsMenuStatus();
  const settings = t('nav.settings');
  return (
    <Box pos="relative" style={{ flexShrink: 0 }}>
      <ToolbarIconButton
        icon={Settings}
        label={status ? fillTemplate(t('nav.menu.withStatus'), { label: settings, status: status.label }) : settings}
        onClick={() => setView('settings')}
      />
      {alert && (
        <Box pos="absolute" top={3} right={3} style={{ pointerEvents: 'none' }}>
          <AlertDot tone={alert} />
        </Box>
      )}
    </Box>
  );
};

const SidebarDock: React.FC<Pick<SidebarFootProps, 'action' | 'search'> & { lead: React.ReactNode }> = ({ action, search, lead }) => {
  const t = useI18nStore((s) => s.t);
  const ActionMark = action.icon;
  return (
    <Box px={12} pt={8} pb="var(--foot-gap, 0.75rem)" style={{ flexShrink: 0 }} data-sidebar-dock="">
    <Group gap={8} wrap="nowrap">
      <ToolbarButtonLookProvider look={ROUND_BUTTON}>{lead}</ToolbarButtonLookProvider>
      <AppButton variant="default" {...ROUND_FILL} fw={400} radius="xl" h="2.5rem" px="sm" flex={1} miw={0} leftSection={<Search size={18} />} aria-label={search.label} aria-haspopup="dialog" onClick={search.onClick}>
        {t('sidebar.dock.search')}
      </AppButton>
      <ActionIcon variant="filled" size={ROUND_BUTTON.box} radius="xl" aria-label={action.label} onClick={action.onClick}>
        <ActionMark size={ROUND_BUTTON.icon} />
      </ActionIcon>
    </Group>
    </Box>
  );
};
