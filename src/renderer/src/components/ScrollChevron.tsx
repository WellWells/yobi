import React from 'react';
import { ActionIcon } from '@mantine/core';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export const SCROLL_CHEVRON_SLOT = 30 + 4;

interface ScrollChevronProps {
  direction: 'back' | 'forward';
  onClick: () => void;
  disabled?: boolean;
}

export const ScrollChevron: React.FC<ScrollChevronProps> = ({ direction, onClick, disabled = false }) => {
  const Icon = direction === 'back' ? ChevronLeft : ChevronRight;
  return (
    <ActionIcon
      variant="subtle"
      size={30}
      radius="sm"
      tabIndex={-1}
      aria-hidden
      disabled={disabled}
      onClick={onClick}
      style={{ flexShrink: 0 }}
    >
      <Icon size={15} />
    </ActionIcon>
  );
};
