import React, { useId } from 'react';
import { Group, Stack, Text } from '@mantine/core';
import styles from '../styles/SettingRow.module.css';
import { FieldLabelContext } from './fieldLabel';

export interface SettingFieldProps {
  label: string;
  hint?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}

export const SettingField: React.FC<SettingFieldProps> = ({ label, hint, children, action }) => {
  const labelId = useId();
  const title = <Text id={labelId} className={styles.name} fz="var(--font-size-base)" c="var(--mantine-color-default-color)">{label}</Text>;
  return (
    <Stack gap={6} data-setting="field">
      {action ? (
        <Group justify="space-between" align="center" wrap="nowrap" gap={8}>
          {title}
          {action}
        </Group>
      ) : title}
      <FieldLabelContext value={labelId}>{children}</FieldLabelContext>
      {hint && <Text fz="var(--font-size-sm)" c="dimmed" className={styles.hint}>{hint}</Text>}
    </Stack>
  );
};
