import React from 'react';
import { Box, Group } from '@mantine/core';
import styles from '../styles/SectionCard.module.css';

export interface SectionTitleProps {
  icon: React.ReactNode;
  label: string;
  mb?: number;
  c?: string;
  help?: React.ReactNode;
  rightSection?: React.ReactNode;
  lead?: boolean;
}

export const SectionTitle: React.FC<SectionTitleProps> = ({ icon, label, mb = 10, c, help, rightSection, lead }) => (
  <Group
    gap={8}
    mb={mb}
    className={styles.title}
    data-lead={lead || undefined}
    c={c ?? 'var(--mantine-color-text)'}
    align="center"
    wrap="nowrap"
  >
    {icon}
    {label}
    {help}
    {rightSection && (
      <Box ml="auto" fw={400} style={{ flexShrink: 0 }}>
        {rightSection}
      </Box>
    )}
  </Group>
);
