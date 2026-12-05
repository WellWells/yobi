import React from 'react';
import { ActionIcon, Tooltip } from '@mantine/core';
import type { LucideIcon } from 'lucide-react';

interface SectionActionButtonProps {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  active?: boolean;
}

export const SectionActionButton = React.forwardRef<
  HTMLButtonElement,
  SectionActionButtonProps & Omit<React.ComponentPropsWithoutRef<'button'>, keyof SectionActionButtonProps | 'color' | 'style'>
>(({ icon: Icon, label, onClick, active = false, ...rest }, ref) => (
  <Tooltip label={label} position="bottom">
    <ActionIcon
      ref={ref}
      {...rest}
      variant={active ? 'light' : 'subtle'}
      size={24}
      radius="sm"
      c={active ? undefined : 'var(--text-muted)'}
      aria-label={label}
      draggable={false}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ' || e.key.startsWith('Arrow')) e.stopPropagation();
      }}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <Icon size={14} />
    </ActionIcon>
  </Tooltip>
));

SectionActionButton.displayName = 'SectionActionButton';
