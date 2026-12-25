import React from 'react';
import { Box, Paper } from '@mantine/core';
import styles from '../styles/SectionCard.module.css';
import { SectionNote } from './SectionNote';
import { SectionTitle } from './SectionTitle';
import { SectionTools } from './SectionTools';

const OFF_CARD: readonly unknown[] = [SectionTitle, SectionNote, SectionTools];

export interface SectionCardProps {
  children: React.ReactNode;
  danger?: boolean;
  style?: React.CSSProperties;
  id?: string;
}

const DANGER_BG = 'color-mix(in srgb, var(--mantine-color-error) 6%, var(--mantine-color-default))';
const DANGER_BORDER = 'color-mix(in srgb, var(--mantine-color-error) 45%, transparent)';

function isOffCard(child: React.ReactNode): boolean {
  return React.isValidElement(child) && OFF_CARD.includes(child.type);
}

function isFoot(child: React.ReactNode): boolean {
  return React.isValidElement<{ foot?: number }>(child) && child.type === SectionNote && Boolean(child.props.foot);
}

export const SectionCard: React.FC<SectionCardProps> = ({ children, danger, style, id }) => {
  const parts = React.Children.toArray(children);
  return (
    <Paper
      id={id}
      withBorder
      shadow="xs"
      radius="md"
      p="md"
      className={styles.card}
      bg={danger ? DANGER_BG : 'var(--mantine-color-default)'}
      style={{ ...(danger ? { borderColor: DANGER_BORDER } : {}), ...style, ...(style?.display === 'block' ? { display: undefined } : {}) }}
    >
      {parts.filter((part) => isOffCard(part) && !isFoot(part))}
      <Box className={styles.body}>{parts.filter((part) => !isOffCard(part))}</Box>
      {parts.filter(isFoot)}
    </Paper>
  );
};
