import React, { useRef } from 'react';
import { Box, Group, Text } from '@mantine/core';
import { CircleCheck, TriangleExclamationPoint, CircleX } from 'lucide-react';
import { useAnnounceOnScreen } from '../hooks/useAnnounceOnScreen';

export type StatusTone = 'success' | 'error' | 'warning';

const ICONS = { success: CircleCheck, error: CircleX, warning: TriangleExclamationPoint } as const;
const ICON_COLOR = {
  success: 'var(--success-text)',
  error: 'var(--error-text)',
  warning: 'var(--warning-text)',
} as const;
const TEXT_COLOR = {
  ...ICON_COLOR,
  success: 'var(--text-muted)',
} as const;

const LINE_HEIGHT = 1.55;
const ICON_SLOT_STYLE = {
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  height: `calc(var(--font-size-sm) * ${LINE_HEIGHT})`,
} as const;

export const StatusLine: React.FC<{ tone: StatusTone; children: React.ReactNode }> = ({ tone, children }) => {
  const Icon = ICONS[tone];
  const textRef = useRef<HTMLParagraphElement>(null);
  useAnnounceOnScreen(textRef, tone !== 'error', tone);

  return (
    <Group gap={6} align="flex-start" wrap="nowrap" fz="var(--font-size-sm)" lh={LINE_HEIGHT} role={tone === 'error' ? 'alert' : undefined}>
      <Box c={ICON_COLOR[tone]} style={ICON_SLOT_STYLE}><Icon size={14} /></Box>
      <Text ref={textRef} inherit c={TEXT_COLOR[tone]} style={{ whiteSpace: 'pre-line' }}>{children}</Text>
    </Group>
  );
};
