import React from 'react';
import { Box } from '@mantine/core';
import styles from '../styles/SectionCard.module.css';

export const SectionTools: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Box className={styles.tools}>{children}</Box>
);
