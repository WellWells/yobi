import React from 'react';
import { ActionIcon, Tooltip } from '@mantine/core';
import { Menu as MMenu } from '../../AppMenu';
import { EllipsisVertical } from 'lucide-react';
import { ROUND_FILL, useToolbarButtonLook } from '../../PanelToolbar';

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

export const HeaderMoreMenu: React.FC<HeaderMoreMenuProps> = ({ opened, onToggle, onClose, t, children }) => {
  const { round, box, icon } = useToolbarButtonLook();
  return (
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
        <ActionIcon onClick={onToggle} aria-label={t('common.moreActions')} variant={round ? 'default' : 'subtle'} {...(round ? ROUND_FILL : {})} size={round ? box : 'md'} radius="xl" c={round ? undefined : 'dimmed'}>
          <EllipsisVertical size={round ? icon : 16} />
        </ActionIcon>
      </Tooltip>
    </MMenu.Target>
    <MMenu.Dropdown>{children}</MMenu.Dropdown>
  </MMenu>
  );
};
