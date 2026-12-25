import React, { createContext, useContext } from 'react';
import { Box, Group } from '@mantine/core';
import { SquarePen } from 'lucide-react';
import { CAPTION_ROW, captionPad } from '../titlebar/constants';
import { useHandheld } from '../../hooks/useHandheld';
import { useNarrowWindow } from '../../hooks/useNarrowWindow';
import { useI18nStore } from '../../store/i18nStore';
import { useResolvedCombo } from '../../store/shortcutStore';
import { comboLabel } from '../../../../shared/shortcuts';
import { isMac } from '../../utils/keyLabels';
import { HANDHELD_ROW, ROUND_BUTTON, TOOLBAR_BUTTON, ToolbarButtonLookProvider, ToolbarIconButton } from '../PanelToolbar';
import { SidebarDrawerButton } from '../SidebarDrawer';
import styles from './ChatHeaderRow.module.css';

interface ChatPage {
  onNewConversation: () => void;
  blank: boolean;
  guest?: boolean;
}

export const ChatPageContext = createContext<ChatPage | null>(null);

function withCombo(label: string, combo: string): string {
  return combo ? `${label} (${combo})` : label;
}

const NarrowLead: React.FC = () => {
  const page = useContext(ChatPageContext);
  const t = useI18nStore((s) => s.t);
  const toggleCombo = comboLabel(useResolvedCombo('view.toggleSidebar'), isMac);
  const newCombo = comboLabel(useResolvedCombo('chat.newConversation'), isMac);
  const named = (label: string, combo: string): string => (page?.guest ? label : withCombo(label, combo));
  return (
    <>
      <SidebarDrawerButton label={named(t('sidebar.expand'), toggleCombo)} />
      {page && (
        <ToolbarIconButton icon={SquarePen} label={named(t('chat.new'), newCombo)} onClick={page.onNewConversation} />
      )}
    </>
  );
};

const HandheldLead: React.FC<{ named: boolean }> = ({ named }) => {
  const page = useContext(ChatPageContext);
  const t = useI18nStore((s) => s.t);
  return (
    <>
      <SidebarDrawerButton />
      {!named && <Box flex={1} />}
      {page && !named && !page.blank && (
        <ToolbarIconButton icon={SquarePen} label={t('chat.new')} onClick={page.onNewConversation} />
      )}
    </>
  );
};

interface ChatHeaderRowProps {
  children: React.ReactNode;
  atWindowEdge?: boolean;
  named?: boolean;
}

export const ChatHeaderRow: React.FC<ChatHeaderRowProps> = ({ children, atWindowEdge = true, named = false }) => {
  const narrow = useNarrowWindow();
  const handheld = useHandheld();
  const edge = atWindowEdge ? 'right' : undefined;
  const layout = handheld
    ? { ...HANDHELD_ROW, pr: captionPad(edge, 'right', HANDHELD_ROW.px), wrap: named ? 'wrap' : 'nowrap', className: named ? styles.named : undefined } as const
    : { gap: 6, wrap: 'nowrap', mih: 47, pl: narrow ? captionPad('left', 'left', 8) : 14, pr: captionPad(edge, 'right', 14) } as const;
  return (
    <ToolbarButtonLookProvider look={handheld ? ROUND_BUTTON : TOOLBAR_BUTTON}>
      <Group
        {...CAPTION_ROW}
        {...layout}
        bg="var(--page-bg)"
        style={{ borderBottom: handheld ? undefined : '1px solid transparent', flexShrink: 0, minWidth: 0 }}
      >
        {handheld ? <HandheldLead named={named} /> : narrow && <NarrowLead />}
        {children}
      </Group>
    </ToolbarButtonLookProvider>
  );
};
