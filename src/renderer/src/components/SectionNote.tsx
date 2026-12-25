import React from 'react';
import { Text } from '@mantine/core';
import styles from '../styles/SectionCard.module.css';

interface SectionNoteProps {
  children: React.ReactNode;
  mb?: number;
  above?: boolean;
  foot?: number;
  c?: string;
}

export const SectionNote: React.FC<SectionNoteProps> = ({ children, mb = 14, above, foot, c }) => (
  <Text className={styles.note} mb={foot ? 0 : mb} mt={foot} c={c} data-above={above || undefined} data-foot={foot ? '' : undefined}>{children}</Text>
);
