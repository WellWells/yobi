import React from 'react';
import { Button, Stack, Text, UnstyledButton } from '@mantine/core';
import { useHandheld } from '../hooks/useHandheld';
import styles from '../styles/SettingRow.module.css';
import { SettingRow } from './SettingRow';

interface Props {
  label: string;
  hint?: string;
  button: string;
  icon: React.ReactNode;
  onClick: () => void;
}

export const SettingAction: React.FC<Props> = ({ label, hint, button, icon, onClick }) => {
  const handheld = useHandheld();
  if (!handheld) {
    return (
      <SettingRow
        label={label}
        hint={hint}
        control={<Button data-danger="" variant="filled" color="red" leftSection={icon} miw={96} style={{ flexShrink: 0 }} onClick={onClick}>{button}</Button>}
      />
    );
  }
  return (
    <UnstyledButton data-setting="row" w="100%" onClick={onClick}>
      <Stack gap={3}>
        <Text fz="var(--font-size-base)" c="var(--danger-text)">{label}</Text>
        {hint && <Text fz="var(--font-size-sm)" c="dimmed" className={styles.hint}>{hint}</Text>}
      </Stack>
    </UnstyledButton>
  );
};
