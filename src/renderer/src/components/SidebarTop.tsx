import React from 'react';
import { Box, Group, Text } from '@mantine/core';
import { YobiMark } from '../config/brandIcons';
import { useI18nStore } from '../store/i18nStore';
import { PanelToolbar, SIDEBAR_BUTTON, ToolbarButtonLookProvider } from './PanelToolbar';
import { SIDEBAR_EDGE, ViewSwitch } from './ViewNav';

/** The space under the main action row, above the list. */
export const ACTION_ROW_GAP = 4;

interface SidebarTopProps {
  /** The sidebar's main action (`SidebarActionRow`: 新對話, 新增流程), with its ▾. */
  action: React.ReactNode;
  /** The icon buttons at the end of the top row. */
  children: React.ReactNode;
}

/**
 * A sidebar's top, as Gemini's and Claude's: the window's title bar over the sidebar carries the
 * app's mark and name with the icon buttons at its end. Under it the 聊天｜流程 switch, then the
 * main action, as Claude's app puts its Chat｜Code switch above New chat: the switch decides what
 * the rows under it are, so switching changes the action below the pointer, and the action sits
 * on the list it adds to. The name is not a control: it is where the window is dragged by. On
 * macOS the traffic lights come first, and the row has room for them and the name both.
 */
export const SidebarTop: React.FC<SidebarTopProps> = ({ action, children }) => {
  const t = useI18nStore((s) => s.t);
  return (
    <>
      <PanelToolbar caption="left" withBottomBorder={false}>
        {/* 4px in: the 20px mark's centre (24px) on the rows' icon column, the folded rail's centre. */}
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
