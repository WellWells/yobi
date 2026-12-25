import React from 'react';
import { UnstyledButton } from '@mantine/core';
import { ChevronDown } from 'lucide-react';
import styles from './ComposerPill.module.css';

interface ComposerPillProps extends React.ComponentPropsWithoutRef<typeof UnstyledButton> {
  icon?: React.ReactNode;
  label: React.ReactNode;
  open: boolean;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'quiet' | 'strong' | 'chip';
  ariaLabel?: string;
  chevron?: boolean;
}

export const ComposerPill = React.forwardRef<HTMLButtonElement, ComposerPillProps>(({
  icon,
  label,
  open,
  onClick,
  disabled = false,
  tone = 'quiet',
  ariaLabel,
  chevron = true,
  ...rest
}, ref) => (
  <UnstyledButton
    {...rest}
    ref={ref}
    onClick={onClick}
    disabled={disabled}
    data-disabled={disabled || undefined}
    data-expanded={open || undefined}
    aria-label={ariaLabel ?? (typeof label === 'string' ? label : undefined)}
    className={[styles.pill, tone !== 'quiet' && styles[tone]].filter(Boolean).join(' ')}
  >
    {icon}
    <span className={styles.label}>{label}</span>
    {chevron && <ChevronDown size={12} className={styles.chevron} />}
  </UnstyledButton>
));

ComposerPill.displayName = 'ComposerPill';
