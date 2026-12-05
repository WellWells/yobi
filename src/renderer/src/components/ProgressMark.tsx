import { Box, Loader, rem } from '@mantine/core';
import { Check, Circle, CircleSlash, CircleX, X } from 'lucide-react';

export type ProgressState = 'done' | 'failed' | 'softFailed' | 'active' | 'skipped' | 'pending';

export const ROW_GAP = 6;
export const MARK_SLOT = 12;
export const LABEL_OFFSET = MARK_SLOT + ROW_GAP;

export const PROGRESS_ROW_STYLE = { display: 'flex', alignItems: 'center', gap: rem(ROW_GAP), minWidth: 0 } as const;

export const MARK_SLOT_STYLE = { flexShrink: 0, display: 'inline-flex', width: rem(MARK_SLOT), justifyContent: 'center' } as const;

function MarkIcon({ state }: { state: ProgressState }) {
  if (state === 'done') return <Check size={11} color="var(--success-text)" />;
  if (state === 'failed') return <X size={11} color="var(--error-text)" />;
  if (state === 'softFailed') return <CircleX size={11} color="var(--warning-text)" />;
  if (state === 'active') return <Loader size={10} />;
  if (state === 'skipped') return <CircleSlash size={10} color="var(--mantine-color-dimmed)" />;
  return <Circle size={9} color="var(--mantine-color-dimmed)" />;
}

export function ProgressMark({ state }: { state: ProgressState }) {
  return (
    <Box component="span" data-progress-mark={state} style={MARK_SLOT_STYLE}>
      <MarkIcon state={state} />
    </Box>
  );
}
