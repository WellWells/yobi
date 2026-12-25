import React, { useEffect, useState } from 'react';
import { Menu } from './AppMenu';
import type { FloatingPosition } from '@mantine/core';
import { writingToolsApi } from '../api/electronApi';
import { MODEL_MENU_MIDDLEWARES } from '../config/modelMenuSizing';
import { Z_POPOVER } from '../config/zLayers';
import { ModelMenuItems } from './chat/ModelMenuItems';
import { AI_MODEL_MENU_ATTR } from './renameKeys';

function stopEvent(event: React.SyntheticEvent): void {
  event.stopPropagation();
}

interface AiModelMenuProps {
  menuLabel: string;
  onPick: (providerUrl: string) => void;
  disabled?: boolean;
  position?: FloatingPosition;
  zIndex?: number;
  onClose?: () => void;
  children: React.ReactElement;
}

export const AiModelMenu: React.FC<AiModelMenuProps> = ({
  menuLabel, onPick, disabled = false, position = 'bottom-end', zIndex = Z_POPOVER, onClose, children,
}) => {
  const [opened, setOpened] = useState(false);
  const [clicked, setClicked] = useState(false);
  const [modelUrl, setModelUrl] = useState('');
  const target = React.cloneElement(children as React.ReactElement<{ onClick?: (event: React.MouseEvent) => void }>, {
    onClick: (event: React.MouseEvent) => {
      setClicked(true);
      (children.props as { onClick?: (event: React.MouseEvent) => void }).onClick?.(event);
    },
  });

  useEffect(() => {
    if (!opened) return undefined;
    let live = true;
    void writingToolsApi.getModel().then((url) => { if (live) setModelUrl(url); }, () => undefined);
    return () => { live = false; };
  }, [opened]);

  return (
    <Menu
      trigger="click-hover"
      openDelay={120}
      closeDelay={200}
      opened={opened}
      onChange={(next) => {
        setOpened(next);
        if (next) return;
        setClicked(false);
        onClose?.();
      }}
      trapFocus={clicked}
      disabled={disabled}
      position={position}
      offset={4}
      withinPortal
      middlewares={MODEL_MENU_MIDDLEWARES}
      zIndex={zIndex}
      returnFocus={false}
      styles={{
        dropdown: {
          background: 'var(--mantine-color-default)',
          borderColor: 'var(--mantine-color-default-border)',
          minWidth: 180,
          overflowY: 'auto',
        },
        item: { fontSize: 'var(--font-size-md)' },
      }}
    >
      <Menu.Target>{target}</Menu.Target>
      <Menu.Dropdown
        title={menuLabel}
        {...{ [AI_MODEL_MENU_ATTR]: '' }}
        onKeyDown={stopEvent}
        onClick={stopEvent}
        onMouseDown={stopEvent}
        onPointerDown={stopEvent}
      >
        <Menu.Label>{menuLabel}</Menu.Label>
        <ModelMenuItems
          value={modelUrl}
          onChange={(url) => {
            setModelUrl(url);
            setOpened(false);
            setClicked(false);
            onPick(url);
          }}
        />
      </Menu.Dropdown>
    </Menu>
  );
};
