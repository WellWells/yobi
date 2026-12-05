import React from 'react';
import { ActionIcon } from '@mantine/core';
import { Ellipsis } from 'lucide-react';
import { MIN_TARGET_PX } from './a11y';
import type { MenuAnchor } from './ContextMenuPortal';

export type { MenuAnchor } from './ContextMenuPortal';

export function menuAnchorBelow(rect: Pick<DOMRect, 'left' | 'top' | 'bottom'>): MenuAnchor {
  const bottom = Math.round(rect.bottom);
  return { x: Math.round(rect.left), y: bottom, height: bottom - Math.round(rect.top) };
}

interface RowMoreButtonProps {
  label: string;
  menuOpen: boolean;
  onOpen: (at: MenuAnchor) => void;
  className?: string;
  pointerOnly?: boolean;
}

export const RowMoreButton: React.FC<RowMoreButtonProps> = ({ label, menuOpen, onOpen, className, pointerOnly = false }) => (
  <ActionIcon
    variant="subtle"
    size={MIN_TARGET_PX}
    radius="xl"
    c="dimmed"
    className={className}
    aria-label={label}
    tabIndex={pointerOnly ? -1 : undefined}
    aria-hidden={pointerOnly || undefined}
    aria-haspopup="menu"
    aria-expanded={menuOpen}
    data-menu-open={menuOpen || undefined}
    draggable={false}
    onMouseDown={(e) => {
      e.preventDefault();
      e.stopPropagation();
    }}
    onPointerDown={(e) => e.stopPropagation()}
    onKeyDown={(e) => {
      if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
    }}
    onClick={(e) => {
      e.stopPropagation();
      onOpen(menuAnchorBelow(e.currentTarget.getBoundingClientRect()));
    }}
  >
    <Ellipsis size={15} />
  </ActionIcon>
);
