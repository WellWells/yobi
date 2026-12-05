import React from 'react';
import { ActionIcon, Menu as MMenu, Tooltip } from '@mantine/core';
import { EllipsisVertical } from 'lucide-react';

interface HeaderMoreMenuProps {
  opened: boolean;
  onToggle: () => void;
  onClose: () => void;
  t: (key: string) => string;
  children: React.ReactNode;
}

const MENU_STYLES = {
  dropdown: {
    background: 'var(--mantine-color-default)',
    borderColor: 'var(--mantine-color-default-border)',
    minWidth: 232,
  },
  item: {
    fontSize: 'var(--font-size-md)',
  },
} as const;

export const HeaderMoreMenu: React.FC<HeaderMoreMenuProps> = ({ opened, onToggle, onClose, t, children }) => (
  <MMenu
    opened={opened}
    onChange={(next) => { if (!next) onClose(); }}
    position="bottom-end"
    offset={8}
    withinPortal
    zIndex={120}
    styles={MENU_STYLES}
  >
    <MMenu.Target>
      {}
      <Tooltip label={t('common.moreActions')} position="bottom" disabled={opened}>
        <ActionIcon onClick={onToggle} aria-label={t('common.moreActions')} variant="subtle" size="md" radius="xl" c="dimmed">
          <EllipsisVertical size={16} />
        </ActionIcon>
      </Tooltip>
    </MMenu.Target>
    <MMenu.Dropdown>{children}</MMenu.Dropdown>
  </MMenu>
);
