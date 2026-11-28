import React from 'react';
import { ActionIcon, Tooltip } from '@mantine/core';
import type { FloatingPosition } from '@mantine/core';
import { Check, Copy } from 'lucide-react';
import { useCopyFeedback } from '../hooks/useCopyFeedback';

interface Props {
  value: string;
  copyLabel: string;
  copiedLabel: string;
  size?: number | string;
  position?: FloatingPosition;
}

export const CopyIconButton: React.FC<Props> = ({
  value, copyLabel, copiedLabel, size = 26, position = 'left',
}) => {
  const { copied, copy } = useCopyFeedback();
  return (
    <Tooltip label={copied ? copiedLabel : copyLabel} position={position}>
      <ActionIcon
        variant="subtle"
        size={size}
        color={copied ? 'var(--mantine-color-success)' : 'gray'}
        onClick={() => { void copy(value); }}
        aria-label={copyLabel}
      >
        {copied ? <Check size={13} /> : <Copy size={13} />}
      </ActionIcon>
    </Tooltip>
  );
};
