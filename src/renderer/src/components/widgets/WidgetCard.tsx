import React, { useId } from 'react';
import { Box, Group, Text } from '@mantine/core';
import type { TurnWidget } from '../../../../shared/widgets/turnWidgets';
import styles from './widgets.module.css';

interface WidgetCardProps {
  kind: TurnWidget['k'];
  title: string;
  aside?: React.ReactNode;
  foot?: React.ReactNode;
  searched?: boolean;
  children: React.ReactNode;
}

export const WidgetCard = React.forwardRef<HTMLDivElement, WidgetCardProps>(({ kind, title, aside, foot, searched, children }, ref) => {
  const id = useId();
  return (
    <Box ref={ref} className={styles.card} role="group" aria-labelledby={id} tabIndex={-1} data-widget={kind} data-find-omit={searched ? undefined : ''} data-find-scope={searched ? '' : undefined} data-selection-ignore>
      <Group gap="2px 12px" align="baseline" wrap="wrap" mb={8}>
        <Text id={id} component="span" fz="var(--font-size-md)" fw={700} c="var(--text-primary)">{title}</Text>
        {aside && <Text component="span" fz="var(--font-size-sm)" c="var(--text-muted)">{aside}</Text>}
      </Group>
      {children}
      {foot && <Box mt={10} fz="var(--font-size-sm)" c="var(--text-muted)" lh={1.55}>{foot}</Box>}
    </Box>
  );
});
WidgetCard.displayName = 'WidgetCard';
