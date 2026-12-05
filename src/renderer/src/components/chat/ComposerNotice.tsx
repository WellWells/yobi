import React from 'react';
import { Anchor, Box, Flex, Group, Text } from '@mantine/core';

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
}) => (
  <Flex
    align="center"
    justify="space-between"
    gap={8}
    p="7px 12px"
    style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}
  >
    <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
      {icon && (
        <Box c="var(--mantine-color-dimmed)" style={{ display: 'flex', flexShrink: 0 }}>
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
