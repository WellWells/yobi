import React from 'react';
import { Box, Stack } from '@mantine/core';
import { PanelLeftOpen } from 'lucide-react';
import { isMac } from '../utils/keyLabels';
import { PanelToolbar, RAIL_BUTTON, TOP_ROW_HEIGHT, ToolbarButtonLookProvider, ToolbarIconButton } from './PanelToolbar';
import { ACTION_ROW_HEIGHT } from './SidebarActionRow';
import { ACTION_ROW_GAP } from './SidebarTop';
import { RailSettings, RailViewSwitch, SIDEBAR_FOOT_STYLE, VIEW_SWITCH_GAP } from './ViewNav';

export const RAIL_WIDTH = isMac ? 76 : 48;

interface SidebarRailProps {
  expandLabel: string;
  navLabel: string;
  onExpand: () => void;
  action: React.ReactNode;
  children: React.ReactNode;
  extra?: React.ReactNode;
  views?: boolean;
  foot?: React.ReactNode;
}

const Slot: React.FC<{ h?: number; mb?: number; style?: React.CSSProperties; children: React.ReactNode }> = ({ h, mb, style, children }) => (
  <Box h={h} mb={mb} display="flex" style={{ alignItems: 'center', justifyContent: 'center', flexShrink: 0, ...style }}>
    {children}
  </Box>
);

export const SidebarRail: React.FC<SidebarRailProps> = ({ expandLabel, navLabel, onExpand, action, children, extra, views = true, foot = <RailSettings /> }) => {
  const expand = <ToolbarIconButton icon={PanelLeftOpen} label={expandLabel} onClick={onExpand} />;
  return (
    <Stack
      component="nav"
      aria-label={navLabel}
      data-region="sidebar"
      gap={0}
      w={RAIL_WIDTH}
      bg="var(--panel-bg)"
      style={{ borderRight: '1px solid var(--mantine-color-default-border)', overflow: 'hidden', position: 'relative', flexShrink: 0 }}
    >
      <ToolbarButtonLookProvider look={RAIL_BUTTON}>
        {}
        <PanelToolbar px={(RAIL_WIDTH - RAIL_BUTTON.box) / 2} py={(TOP_ROW_HEIGHT - RAIL_BUTTON.box) / 2} caption="left" withBottomBorder={false}>
          {!isMac && expand}
        </PanelToolbar>
        {views && <Slot mb={VIEW_SWITCH_GAP}><RailViewSwitch /></Slot>}
        <Slot h={ACTION_ROW_HEIGHT} mb={ACTION_ROW_GAP}>{action}</Slot>
        {}
        <Stack gap={6} align="center" pt={(RAIL_BUTTON.box - ACTION_ROW_HEIGHT) / 2 + 6 - ACTION_ROW_GAP}>
          {isMac && expand}
          {children}
        </Stack>
        <Box flex={1} />
        {}
        <Slot h={1 + 8 + ACTION_ROW_HEIGHT + 8} style={SIDEBAR_FOOT_STYLE}>{foot}</Slot>
      </ToolbarButtonLookProvider>
      {extra}
    </Stack>
  );
};
