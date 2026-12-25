import React from 'react';
import { Box, Group, Text } from '@mantine/core';
import { YobiMark } from '../config/brandIcons';
import { useI18nStore } from '../store/i18nStore';
import { useHandheld } from '../hooks/useHandheld';
import { PanelToolbar, ROUND_BUTTON, SIDEBAR_BUTTON, ToolbarButtonLookProvider } from './PanelToolbar';
import { CAPTION_ROW } from './titlebar/constants';
import { QueueSheetButton } from './titlebar/QueuePill';
import { SIDEBAR_EDGE, ViewSwitch } from './ViewNav';

export const ACTION_ROW_GAP = 4;

interface SidebarTopProps {
  action: React.ReactNode;
  more?: React.ReactNode;
  children: React.ReactNode;
  views?: boolean;
}

export const SidebarTop: React.FC<SidebarTopProps> = ({ action, more, children, views = true }) => {
  const t = useI18nStore((s) => s.t);
  const handheld = useHandheld();
  if (handheld) {
    return (
      <>
        <Group {...CAPTION_ROW} justify="space-between" wrap="nowrap" mih={56} pl={18} pr={12} style={{ flexShrink: 0 }}>
          <Text fz="var(--font-size-display)" fw={600} truncate>{t('app.name')}</Text>
          <Group gap={8} wrap="nowrap" style={{ flexShrink: 0 }}>
            <QueueSheetButton />
            <ToolbarButtonLookProvider look={ROUND_BUTTON}>{more}</ToolbarButtonLookProvider>
          </Group>
        </Group>
        {views && <ViewSwitch />}
      </>
    );
  }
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
      {views && <ViewSwitch />}
      <Box display="flex" px={SIDEBAR_EDGE} pb={ACTION_ROW_GAP} style={{ flexShrink: 0 }}>{action}</Box>
    </>
  );
};
