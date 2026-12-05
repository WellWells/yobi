import React from 'react';
import { Box, Group, Text } from '@mantine/core';
import { YobiMark } from '../config/brandIcons';
import { useI18nStore } from '../store/i18nStore';
import { PanelToolbar, SIDEBAR_BUTTON, ToolbarButtonLookProvider } from './PanelToolbar';
import { SIDEBAR_EDGE, ViewSwitch } from './ViewNav';

export const ACTION_ROW_GAP = 4;

interface SidebarTopProps {
  action: React.ReactNode;
  children: React.ReactNode;
}

export const SidebarTop: React.FC<SidebarTopProps> = ({ action, children }) => {
  const t = useI18nStore((s) => s.t);
  return (
    <>
      <PanelToolbar caption="left" withBottomBorder={false}>
        {}
        <Group gap={8} wrap="nowrap" pl={4} miw={0}>
          <YobiMark size={20} />
          <Text fz="var(--font-size-3xl)" fw={600} truncate>{t('app.name')}</Text>
        </Group>
        <ToolbarButtonLookProvider look={SIDEBAR_BUTTON}>
          <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>{children}</Group>
        </ToolbarButtonLookProvider>
      </PanelToolbar>
      <ViewSwitch />
      <Box display="flex" px={SIDEBAR_EDGE} pb={ACTION_ROW_GAP} style={{ flexShrink: 0 }}>{action}</Box>
    </>
  );
};
