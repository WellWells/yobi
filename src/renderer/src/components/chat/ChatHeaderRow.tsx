import React, { createContext, useContext } from 'react';
import { Group } from '@mantine/core';
import { SquarePen } from 'lucide-react';
import { CAPTION_ROW, captionPad } from '../titlebar/constants';
import { useNarrowWindow } from '../../hooks/useNarrowWindow';
import { useI18nStore } from '../../store/i18nStore';
import { useResolvedCombo } from '../../store/shortcutStore';
import { comboLabel } from '../../../../shared/shortcuts';
import { isMac } from '../../utils/keyLabels';
import { ToolbarIconButton } from '../PanelToolbar';
import { SidebarDrawerButton } from '../SidebarDrawer';

export const NewConversationContext = createContext<(() => void) | null>(null);

function withCombo(label: string, combo: string): string {
  return combo ? `${label} (${combo})` : label;
}

const NarrowLead: React.FC = () => {
  const onNewConversation = useContext(NewConversationContext);
  const t = useI18nStore((s) => s.t);
  const toggleCombo = comboLabel(useResolvedCombo('view.toggleSidebar'), isMac);
  const newCombo = comboLabel(useResolvedCombo('chat.newConversation'), isMac);
  return (
    <>
      <SidebarDrawerButton label={withCombo(t('sidebar.expand'), toggleCombo)} />
      {onNewConversation && (
        <ToolbarIconButton icon={SquarePen} label={withCombo(t('chat.new'), newCombo)} onClick={onNewConversation} />
      )}
    </>
  );
};

interface ChatHeaderRowProps {
  children: React.ReactNode;
  atWindowEdge?: boolean;
}

export const ChatHeaderRow: React.FC<ChatHeaderRowProps> = ({ children, atWindowEdge = true }) => {
  const narrow = useNarrowWindow();
  return (
    <Group
      {...CAPTION_ROW}
      gap={6}
      wrap="nowrap"
      mih={47}
      pl={narrow ? captionPad('left', 'left', 8) : 14}
      pr={captionPad(atWindowEdge ? 'right' : undefined, 'right', 14)}
      bg="var(--page-bg)"
      style={{ borderBottom: '1px solid transparent', flexShrink: 0, minWidth: 0 }}
    >
      {narrow && <NarrowLead />}
      {children}
    </Group>
  );
};
