import React, { useRef } from 'react';
import { Box, Group, Loader, Text } from '@mantine/core';
import type { WidgetAsked } from '../../store/widgetStore';
import { useAnnounceOnScreen } from '../../hooks/useAnnounceOnScreen';
import { AppButton } from '../AppButton';
import { StatusLine } from '../StatusLine';

interface WidgetReadProps {
  asked?: WidgetAsked;
  none?: string;
  onAgain: () => void;
  t: (key: string) => string;
}

export function WidgetRead({ asked, none, onAgain, t }: WidgetReadProps): React.ReactElement | null {
  const line = useRef<HTMLDivElement>(null);
  const reading = asked?.state === 'reading';
  useAnnounceOnScreen(line, reading);
  if (!asked) return null;
  return (
    <Box mt={8} ref={line}>
      {reading && (
        <Group gap={6} wrap="nowrap">
          <Loader size={14} aria-hidden />
          <Text component="span" fz="var(--font-size-sm)" c="var(--text-muted)">{t('widget.read.busy')}</Text>
        </Group>
      )}
      {asked.state === 'none' && <StatusLine tone="warning">{none}</StatusLine>}
      {asked.state === 'error' && (
        <Group gap="4px 10px">
          <StatusLine tone="error">{asked.error ?? t(`widget.error.${asked.query.k}`)}</StatusLine>
          <AppButton variant="subtle" size="compact-sm" onClick={onAgain}>{t('widget.read.again')}</AppButton>
        </Group>
      )}
    </Box>
  );
}
