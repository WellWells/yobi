import React from 'react';
import { ActionIcon } from '@mantine/core';
import { Ellipsis } from 'lucide-react';
import { MIN_TARGET_PX } from './a11y';

export interface MenuAnchor {
  x: number;
  y: number;
}

/** Where a row menu opened from its "⋯" button starts: under the button's left edge. */
export function menuAnchorBelow(rect: Pick<DOMRect, 'left' | 'bottom'>): MenuAnchor {
  return { x: Math.round(rect.left), y: Math.round(rect.bottom) };
}

interface RowMoreButtonProps {
  label: string;
  /** The row's menu is open; the button stays visible and says so to assistive tech. */
  menuOpen: boolean;
  onOpen: (at: MenuAnchor) => void;
  className?: string;
  /**
   * The row is an item of a tree with roving focus (the sidebars): the button is a pointer
   * affordance only — not a Tab stop and hidden from assistive tech, since the row's own
   * context-menu key (Shift+F10 / the menu key) opens the same menu (WCAG 2.1.1, 2.4.3; axe
   * nested-interactive would otherwise count it inside the row).
   */
  pointerOnly?: boolean;
}

/**
 * The "⋯" at a list row's right edge: the row's right-click menu, for a mouse without a second
 * button and for the keyboard. The row decides when it shows (hover, focus, selection, menu open)
 * through `className`. A press on it is the button's alone: it must not open or select the row,
 * start dragging a conversation out of the window (mousedown's default is what starts a drag), or
 * pick a flow up for sorting (dnd-kit listens for pointerdown and Enter/Space on the row).
 */
export const RowMoreButton: React.FC<RowMoreButtonProps> = ({ label, menuOpen, onOpen, className, pointerOnly = false }) => (
  <ActionIcon
    variant="subtle"
    // 24×24, the smallest pointer target beside another (WCAG 2.5.8); Mantine's "sm" is 22.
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
      // Also keeps the open menu's outside-click close from firing: the click below toggles it.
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
