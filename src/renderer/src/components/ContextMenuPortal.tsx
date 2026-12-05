import React, { useEffect } from 'react';
import { Box, Menu } from '@mantine/core';
import { Z_CONTEXT_MENU } from '../config/zLayers';

export interface MenuAnchor {
  x: number;
  y: number;
  height?: number;
}

export interface ContextMenuPortalProps {
  position: MenuAnchor | null;
  onClose: () => void;
  children: React.ReactNode;
  trapFocus?: boolean;
  dropdownRef?: React.Ref<HTMLDivElement>;
  onEscape?: () => void;
}

export const ContextMenuPortal: React.FC<ContextMenuPortalProps> = ({
  position,
  onClose,
  children,
  trapFocus = true,
  dropdownRef,
  onEscape,
}) => {
  useEffect(() => {
    if (!position) return;
    const close = () => onClose();
    window.addEventListener('mousedown', close);
    window.addEventListener('scroll', close, true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      close();
      onEscape?.();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [position, onClose, onEscape]);

  if (!position) return null;
  const height = position.height ?? 0;

  return (
    <Box
      pos="fixed"
      top={position.y - height}
      left={position.x}
      style={{ zIndex: Z_CONTEXT_MENU }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <Menu opened withinPortal={false} position="bottom-start" offset={0} zIndex={Z_CONTEXT_MENU} trapFocus={trapFocus}>
        <Menu.Target><Box w={0} h={height} /></Menu.Target>
        <Menu.Dropdown ref={dropdownRef}>{children}</Menu.Dropdown>
      </Menu>
    </Box>
  );
};
