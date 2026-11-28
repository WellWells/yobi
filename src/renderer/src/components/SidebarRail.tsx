import React from 'react';
import { Box, Stack } from '@mantine/core';
import { PanelLeftOpen } from 'lucide-react';
import { isMac } from '../utils/keyLabels';
import { PanelToolbar, RAIL_BUTTON, TOP_ROW_HEIGHT, ToolbarButtonLookProvider, ToolbarIconButton } from './PanelToolbar';
import { ACTION_ROW_HEIGHT } from './SidebarActionRow';
import { ACTION_ROW_GAP } from './SidebarTop';
import { RailSettings, RailViewButton, SIDEBAR_FOOT_STYLE, VIEW_SWITCH_GAP, VIEW_SWITCH_HEIGHT } from './ViewNav';

// The folded sidebar: an icon rail as wide as one rail button (`RAIL_BUTTON`) and its margins, so
// its centre line (24px in) is the open sidebar's icon column. On macOS its top row is the traffic
// lights' (16px in, 52px wide), so the rail is as wide as they need.
export const RAIL_WIDTH = isMac ? 76 : 48;

interface SidebarRailProps {
  /** The way back to the whole sidebar, with its shortcut in the name. */
  expandLabel: string;
  /** The sidebar's landmark name (the rail is the same navigation, folded). */
  navLabel: string;
  onExpand: () => void;
  /** The other view with a sidebar, where the open sidebar has its Chat | Flows switch. */
  otherView: 'chat' | 'flow';
  /** The sidebar's main action (New chat, New flow), where the open sidebar has its row. */
  action: React.ReactNode;
  /** The rest of the sidebar's actions, under the main one: search. */
  children: React.ReactNode;
  /** Kept mounted while folded (dialogs the menu bar can open). */
  extra?: React.ReactNode;
}

/** A slot as tall as the open sidebar's part, holding its button on the same centre line. */
const Slot: React.FC<{ h: number; mb?: number; style?: React.CSSProperties; children: React.ReactNode }> = ({ h, mb, style, children }) => (
  <Box h={h} mb={mb} display="flex" style={{ alignItems: 'center', justifyContent: 'center', flexShrink: 0, ...style }}>
    {children}
  </Box>
);

/**
 * A sidebar folded, as ChatGPT's and Claude's: folding only hides the words.
 * Each button stays where the open sidebar has the same thing, in its icon column: the other view
 * at the Chat | Flows switch, the main action at its row, Settings at the Settings row under the same rule;
 * search, which the open sidebar keeps in its top row, comes under the main action. The top row is
 * the window's title bar over the rail with the way back; on macOS the traffic lights fill it, so
 * the way back leads the buttons under the main action. The chat and flow sidebars fold to this.
 */
export const SidebarRail: React.FC<SidebarRailProps> = ({ expandLabel, navLabel, onExpand, otherView, action, children, extra }) => {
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
        {/* The rail's bigger button in the top row, which keeps the height every top row shares. */}
        <PanelToolbar px={(RAIL_WIDTH - RAIL_BUTTON.box) / 2} py={(TOP_ROW_HEIGHT - RAIL_BUTTON.box) / 2} caption="left" withBottomBorder={false}>
          {!isMac && expand}
        </PanelToolbar>
        <Slot h={VIEW_SWITCH_HEIGHT} mb={VIEW_SWITCH_GAP}><RailViewButton to={otherView} /></Slot>
        <Slot h={ACTION_ROW_HEIGHT} mb={ACTION_ROW_GAP}>{action}</Slot>
        {/* 6px under the main action's bigger box, which overhangs its row-high slot by 3px. */}
        <Stack gap={6} align="center" pt={(RAIL_BUTTON.box - ACTION_ROW_HEIGHT) / 2 + 6 - ACTION_ROW_GAP}>
          {isMac && expand}
          {children}
        </Stack>
        <Box flex={1} />
        {/* SettingsFooter's height: its rule, then 8px either side of the 30px row. */}
        <Slot h={1 + 8 + ACTION_ROW_HEIGHT + 8} style={SIDEBAR_FOOT_STYLE}><RailSettings /></Slot>
      </ToolbarButtonLookProvider>
      {extra}
    </Stack>
  );
};
