import React from 'react';
import { SegmentedControl as MSegmentedControl } from '@mantine/core';
import type { MantineSize } from '@mantine/core';

interface AppSegmentedControlProps {
  value: string;
  options: { value: string; label: React.ReactNode }[];
  onChange: (value: string) => void;
  fullWidth?: boolean;
  size?: MantineSize;
  quiet?: boolean;
  orientation?: 'horizontal' | 'vertical';
  disabled?: boolean;
  'aria-labelledby'?: string;
}

const BRAND_SEGMENT_VARS = { '--sc-color': 'var(--mantine-primary-color-filled)', '--sc-shadow': 'none' } as const;

export const AppSegmentedControl: React.FC<AppSegmentedControlProps> = ({
  value,
  options,
  onChange,
  fullWidth = true,
  size,
  quiet = false,
  orientation,
  disabled,
  'aria-labelledby': labelledBy,
}) => (
  <MSegmentedControl
    value={value}
    onChange={onChange}
    data={options}
    fullWidth={fullWidth}
    size={size}
    orientation={orientation}
    disabled={disabled}
    role={labelledBy ? 'radiogroup' : undefined}
    aria-labelledby={labelledBy}
    vars={() => ({
      root: quiet ? { '--sc-color': 'var(--mantine-color-accent-dim)' } : BRAND_SEGMENT_VARS,
    })}
    styles={{
      root: {
        maxWidth: '100%',
        ...(fullWidth ? {} : { flexShrink: 0 }),
        background: 'var(--mantine-color-bg-tertiary)',
        border: '1px solid var(--mantine-color-default-border)',
        ...(quiet ? {} : { '--sc-label-color': 'var(--mantine-primary-color-contrast)' }),
      } as React.CSSProperties,
      indicator: {
        borderRadius: 'var(--mantine-radius-sm)',
        boxShadow: quiet ? 'none' : '0 1px 3px rgba(0, 0, 0, 0.15)',
      },
      control: { flex: fullWidth ? '1 1 auto' : '0 1 auto', minWidth: 0 },
      label: {
        fontSize: 'var(--font-size-sm)',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        transition: 'color 150ms ease',
        ...(orientation === 'vertical' ? { padding: 0 } : {}),
      },
    }}
  />
);
