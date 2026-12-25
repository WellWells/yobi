import React from 'react';
import { Switch } from '@mantine/core';
import type { AccessibleNameProps } from './a11y';

export type ToggleSwitchProps = {
  id?: string;
  checked: boolean;
  onChange: React.ChangeEventHandler<HTMLInputElement>;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  disabled?: boolean;
  description?: React.ReactNode;
  tabIndex?: number;
} & AccessibleNameProps;

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  id,
  checked,
  onChange,
  size = 'md',
  disabled,
  label,
  description,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  tabIndex,
}) => (
  <Switch
    id={id}
    checked={checked}
    onChange={onChange}
    tabIndex={tabIndex}
    color="var(--mantine-color-success)"
    size={size}
    withThumbIndicator={false}
    disabled={disabled}
    label={label}
    description={description}
    aria-label={ariaLabel}
    aria-labelledby={ariaLabelledBy}
    styles={{
      track: {
        cursor: disabled ? 'not-allowed' : 'pointer',
        borderColor: checked ? 'var(--mantine-color-success)' : 'var(--border-control)',
        backgroundColor: checked ? 'var(--mantine-color-success)' : 'var(--border-control)',
      },
    }}
  />
);
