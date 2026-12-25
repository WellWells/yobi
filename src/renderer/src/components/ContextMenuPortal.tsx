import React, { useEffect, useState } from 'react';
import { Box } from '@mantine/core';
import { Z_CONTEXT_MENU } from '../config/zLayers';
import { useHandheld } from '../hooks/useHandheld';
import { Menu } from './AppMenu';

export interface MenuAnchor {
  x: number;
  y: number;
  height?: number;
}

export interface ContextMenuPortalProps {
  position: MenuAnchor | null;
  onClose: () => void;
  children: React.ReactNode;
  title?: string;
  trapFocus?: boolean;
  dropdownRef?: React.Ref<HTMLDivElement>;
  onEscape?: () => void;
}

export function useLastOpened<T>(menu: T | null): T | null {
  const [last, setLast] = useState(menu);
  if (menu !== null && menu !== last) setLast(menu);
  return menu ?? last;
}

export const ContextMenuPortal: React.FC<ContextMenuPortalProps> = (props) => (
  useHandheld() ? <ContextSheet {...props} /> : <ContextMenu {...props} />
);

const ContextSheet: React.FC<ContextMenuPortalProps> = ({ position, onClose, children, title, dropdownRef }) => (
  <Menu opened={position !== null} onChange={(opened) => { if (!opened) onClose(); }}>
    <Menu.Dropdown ref={dropdownRef} title={title}>{children}</Menu.Dropdown>
  </Menu>
);

const ContextMenu: React.FC<ContextMenuPortalProps> = ({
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
      style={{ top: position.y - height, left: position.x, zIndex: Z_CONTEXT_MENU }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <Menu opened withinPortal={false} position="bottom-start" offset={0} zIndex={Z_CONTEXT_MENU} trapFocus={trapFocus}>
        <Menu.Target><Box w={0} style={{ height }} /></Menu.Target>
        <Menu.Dropdown ref={dropdownRef}>{children}</Menu.Dropdown>
      </Menu>
    </Box>
  );
};
