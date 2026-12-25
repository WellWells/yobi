import React from 'react';
import { Box, UnstyledButton } from '@mantine/core';
import { ArrowUpRight, Check, ChevronRight } from 'lucide-react';
import { ToggleSwitch } from './ToggleSwitch';
import styles from './ListCard.module.css';

export const ListCard: React.FC<React.ComponentPropsWithoutRef<'div'>> = ({ children, ...rest }) => (
  <Box {...rest} className={styles.card}>{children}</Box>
);

interface ListRowProps {
  icon?: React.ReactNode;
  label: string;
  note?: string;
  value?: React.ReactNode;
  kind?: 'page' | 'link' | 'switch' | 'check';
  on?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export const ListRow: React.FC<ListRowProps & Omit<React.ComponentPropsWithoutRef<'button'>, keyof ListRowProps | 'color' | 'style' | 'children'>> = ({
  icon, label, note, value, kind, on = false, disabled = false, onClick, ...rest
}) => (
  <UnstyledButton
    {...rest}
    className={styles.row}
    role={kind === 'switch' ? 'switch' : kind === 'check' ? 'checkbox' : undefined}
    aria-checked={kind === 'switch' || kind === 'check' ? on : undefined}
    aria-disabled={disabled || undefined}
    data-icon={icon ? '' : undefined}
    onClick={() => { if (!disabled) onClick(); }}
  >
    {icon}
    <Box component="span" className={styles.words}>
      {label}
      {note && <Box component="span" className={styles.note}>{note}</Box>}
    </Box>
    <Box component="span" className={styles.end}>
      {value}
      {kind === 'page' && <ChevronRight size={16} aria-hidden />}
      {kind === 'link' && <ArrowUpRight size={16} aria-hidden />}
      {kind === 'check' && on && <Check size={18} color="var(--mantine-color-accent-text)" aria-hidden />}
      {kind === 'switch' && (
        <Box component="span" aria-hidden display="flex" style={{ pointerEvents: 'none' }}>
          <ToggleSwitch checked={on} onChange={() => {}} tabIndex={-1} aria-label={label} />
        </Box>
      )}
    </Box>
  </UnstyledButton>
);
