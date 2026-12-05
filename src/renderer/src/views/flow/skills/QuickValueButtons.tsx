import React from 'react';
import { Group } from '@mantine/core';
import { AppButton } from '../../../components/AppButton';

export interface QuickValue {
  value: string;
  label: string;
}

export const QuickValueButtons: React.FC<{
  values: readonly QuickValue[];
  current: string;
  onPick: (value: string) => void;
  label: string;
}> = ({ values, current, onPick, label }) => (
  <Group gap={6} wrap="wrap" role="group" aria-label={label} mt={-2}>
    {values.map((item) => (
      <AppButton
        key={item.value || '(blank)'}
        size="compact-xs"
        variant={current.trim() === item.value ? 'light' : 'default'}
        aria-pressed={current.trim() === item.value}
        onClick={() => onPick(item.value)}
      >
        {item.label}
      </AppButton>
    ))}
  </Group>
);
