import React from 'react';
import { Box, Text } from '@mantine/core';
import { useI18nStore } from '../store/i18nStore';
import { isWebClient } from '../utils/webClient';
import styles from './AtComputer.module.css';

interface AtComputerProps {
  children: React.ReactNode;
  as?: 'state' | 'word' | 'nothing' | 'text';
}

export const AtComputer: React.FC<AtComputerProps> = ({ children, as = 'state' }) => {
  const word = useI18nStore((s) => s.t('web.settings.here'));
  if (!isWebClient()) return <>{children}</>;
  if (as === 'nothing') return null;
  if (as === 'word') return <Text data-row-value="" fz="var(--font-size-sm)" c="dimmed" style={{ whiteSpace: 'nowrap' }}>{word}</Text>;
  return (
    <Box component="fieldset" disabled className={as === 'text' ? styles.text : undefined} m={0} p={0} bd={0} style={{ display: 'contents' }}>
      {children}
    </Box>
  );
};
