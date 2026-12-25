import React from 'react';
import { Box, Text, UnstyledButton } from '@mantine/core';
import type { LucideIcon } from 'lucide-react';
import { SIDEBAR_CHEVRON, SIDEBAR_ICON, ToolbarButtonLookProvider } from './PanelToolbar';
import styles from './SidebarActionRow.module.css';

export const ACTION_ROW_HEIGHT = 30;

export interface SidebarActionRowProps extends Omit<React.ComponentPropsWithoutRef<'button'>, 'onClick' | 'children' | 'color' | 'style'> {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  current?: boolean;
  trailing?: React.ReactNode;
  end?: React.ReactNode;
}

export const SidebarActionRow = React.forwardRef<HTMLButtonElement, SidebarActionRowProps>(({
  icon: Icon, label, onClick, current = false, trailing, end, ...rest
}, ref) => (
  <Box className={styles.row} data-selected={current || undefined}>
    <UnstyledButton ref={ref} {...rest} aria-current={current ? 'page' : undefined} className={styles.button} onClick={onClick}>
      <Icon size={SIDEBAR_ICON} />
      <Text component="span" fz="var(--font-size-base)" fw={500} truncate>{label}</Text>
      {end && <Box component="span" className={styles.end}>{end}</Box>}
    </UnstyledButton>
    {trailing && <ToolbarButtonLookProvider look={SIDEBAR_CHEVRON}>{trailing}</ToolbarButtonLookProvider>}
  </Box>
));

SidebarActionRow.displayName = 'SidebarActionRow';
