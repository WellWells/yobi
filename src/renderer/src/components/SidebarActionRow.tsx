import React from 'react';
import { Box, Text, UnstyledButton } from '@mantine/core';
import type { LucideIcon } from 'lucide-react';
import { SIDEBAR_CHEVRON, SIDEBAR_ICON, ToolbarButtonLookProvider } from './PanelToolbar';
import styles from './SidebarActionRow.module.css';

/** The row's height (`.row` in the stylesheet, 1.875rem): a toolbar button's 30px. */
export const ACTION_ROW_HEIGHT = 30;

export interface SidebarActionRowProps extends Omit<React.ComponentPropsWithoutRef<'button'>, 'onClick' | 'children' | 'color' | 'style'> {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  /** Controls at the row's right end, beside (not inside) the row's own button. */
  trailing?: React.ReactNode;
  /** Drawn inside the button, at its right end: a status dot, the ⌃ of a row that opens a menu. */
  end?: React.ReactNode;
}

/**
 * A sidebar's main action ("New chat", "New flow"), leading its toolbar and filling the width the
 * icon buttons leave: drawn as a list row, with no border and a fill only on hover. Forwards its
 * ref and any other button props (a menu's aria attributes) to the row's button, so it can be a
 * Tooltip or Menu target.
 */
export const SidebarActionRow = React.forwardRef<HTMLButtonElement, SidebarActionRowProps>(({
  icon: Icon, label, onClick, trailing, end, ...rest
}, ref) => (
  <Box className={styles.row}>
    <UnstyledButton ref={ref} {...rest} className={styles.button} onClick={onClick}>
      <Icon size={SIDEBAR_ICON} />
      <Text component="span" fz="var(--font-size-base)" fw={500} truncate>{label}</Text>
      {end && <Box component="span" className={styles.end}>{end}</Box>}
    </UnstyledButton>
    {trailing && <ToolbarButtonLookProvider look={SIDEBAR_CHEVRON}>{trailing}</ToolbarButtonLookProvider>}
  </Box>
));

SidebarActionRow.displayName = 'SidebarActionRow';
