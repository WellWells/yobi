import React from 'react';
import { ActionIcon, Tooltip } from '@mantine/core';
import { Menu as MMenu } from '../AppMenu';
import { Pin, PinOff } from 'lucide-react';
import type { OutputFile } from '../../../../shared/types';

export function selectionPinTarget(files: readonly OutputFile[], selected: ReadonlySet<string>): boolean | null {
  const picked = files.filter((file) => selected.has(file.path));
  if (picked.length === 0) return null;
  return !picked.every((file) => file.pinned);
}

interface SelectionPinProps {
  target: boolean | null;
  onPin: (pinned: boolean) => void;
  disabled?: boolean;
  t: (key: string) => string;
}

export const SelectionPinMenuItem: React.FC<SelectionPinProps> = ({ target, onPin, disabled, t }) => (
  <MMenu.Item
    leftSection={target === false ? <PinOff size={13} /> : <Pin size={13} />}
    disabled={disabled || target === null}
    onClick={() => { if (target !== null) onPin(target); }}
  >
    {t(target === false ? 'context.unpin' : 'context.pin')}
  </MMenu.Item>
);

export const SelectionPinButton: React.FC<SelectionPinProps> = ({ target, onPin, disabled, t }) => {
  const label = t(target === false ? 'context.unpin' : 'context.pin');
  return (
    <Tooltip label={label} position="top">
      <ActionIcon
        size="input-xs"
        variant="default"
        aria-label={label}
        disabled={disabled || target === null}
        onClick={() => { if (target !== null) onPin(target); }}
      >
        {target === false ? <PinOff size={14} /> : <Pin size={14} />}
      </ActionIcon>
    </Tooltip>
  );
};
