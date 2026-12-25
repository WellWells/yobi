import React from 'react';
import { Box, Group, Stack, Text } from '@mantine/core';
import styles from '../styles/SettingRow.module.css';

export interface SettingRowProps {
  label: React.ReactNode;
  hint?: React.ReactNode;
  control: React.ReactNode;
  alignStart?: boolean;
  sub?: boolean;
}

export const SettingRow: React.FC<SettingRowProps> = ({ label, hint, control, alignStart, sub }) => (
  <Group className={styles.row} data-setting="row" justify="space-between" align={alignStart ? 'flex-start' : 'center'} gap={12} wrap="wrap">
    <Stack className={styles.label} gap={0} style={{ minWidth: 0 }}>
      <Text className={styles.name} data-sub={sub || undefined} fz={sub ? 'var(--font-size-sm)' : 'var(--font-size-base)'} c="var(--mantine-color-default-color)" mb={hint ? 3 : 0}>{label}</Text>
      {hint && <Text fz={sub ? 'var(--font-size-xs)' : 'var(--font-size-sm)'} c="dimmed" className={styles.hint}>{hint}</Text>}
    </Stack>
    <Box className={styles.control} style={{ flexShrink: 0 }}>{control}</Box>
  </Group>
);
