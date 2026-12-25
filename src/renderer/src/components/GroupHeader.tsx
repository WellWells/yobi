import React from 'react';
import { Divider, Group } from '@mantine/core';

interface GroupHeaderProps {
  label: string;
  variant?: 'divider' | 'plain' | 'sub';
  icon?: React.ReactNode;
  mb?: number;
}

const LABEL_SIZE = 'var(--font-size-sm)';
const LABEL_WEIGHT = 600;
const LABEL_COLOR = 'var(--text-muted)';

export const GroupHeader: React.FC<GroupHeaderProps> = ({ label, variant = 'divider', icon, mb }) => {
  if (variant === 'sub') {
    return (
      <Group gap={6} wrap="nowrap" mb={mb} h={26} fz={LABEL_SIZE} c={LABEL_COLOR}>
        {icon}
        {label}
      </Group>
    );
  }
  if (variant === 'plain') {
    return (
      <Group gap={6} wrap="nowrap" mb={mb} fz={LABEL_SIZE} fw={LABEL_WEIGHT} c={LABEL_COLOR}>
        {icon}
        {label}
      </Group>
    );
  }
  return (
    <Divider
      data-setting="group"
      label={label}
      labelPosition="left"
      mb={mb ?? 10}
      mt={6}
      styles={{
        label: {
          fontSize: LABEL_SIZE,
          fontWeight: LABEL_WEIGHT,
          color: LABEL_COLOR,
        },
      }}
    />
  );
};
