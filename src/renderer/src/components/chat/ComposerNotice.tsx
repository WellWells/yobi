import React from 'react';
import { Anchor, Box, Flex, Group, Text } from '@mantine/core';
import { useHandheld } from '../../hooks/useHandheld';
import { ADD_BUTTON_SIZE, HANDHELD_ADD_BUTTON_SIZE, ROW_GAP, ROW_PADDING } from './composerOneRow';

const TEXT_INSET = `calc(${ROW_PADDING}px + 0.5rem)`;

interface ComposerNoticeProps {
  icon?: React.ReactNode;
  message: string;
  actionLabel?: string | null;
  onAction?: (() => void) | null;
}

export const ComposerNotice: React.FC<ComposerNoticeProps> = ({
  icon,
  message,
  actionLabel,
  onAction,
}) => {
  const handheld = useHandheld();
  return (
    <Flex
      align="center"
      justify="space-between"
      gap={8}
      pt={10}
      style={{ paddingLeft: !icon ? TEXT_INSET : handheld ? '0.4375rem' : ROW_PADDING, paddingRight: TEXT_INSET }}
    >
      <Group wrap="nowrap" style={{ minWidth: 0, gap: ROW_GAP }}>
        {icon && (
          <Box
            c="var(--mantine-color-dimmed)"
            w={handheld ? HANDHELD_ADD_BUTTON_SIZE : ADD_BUTTON_SIZE}
            style={{ display: 'flex', justifyContent: 'center', flexShrink: 0 }}
          >
            {icon}
          </Box>
        )}
        {}
        <Text
          fz="var(--font-size-sm)"
          c="var(--mantine-color-dimmed)"
          truncate="end"
          style={{ minWidth: 0 }}
        >
          {message}
        </Text>
      </Group>
      {actionLabel && onAction && (
        <Anchor
          component="button"
          type="button"
          onClick={onAction}
          fz="var(--font-size-sm)"
          c="var(--mantine-color-accent-text)"
          style={{ flexShrink: 0 }}
        >
          {actionLabel}
        </Anchor>
      )}
    </Flex>
  );
};
