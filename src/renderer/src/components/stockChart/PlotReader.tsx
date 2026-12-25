import React, { useState } from 'react';
import { Box, Group, Stack, Text } from '@mantine/core';
import { isComposingKey } from '../../utils/imeKeys';
import styles from './StockChartCard.module.css';

export interface ReadoutRow { label: string; value: string; line?: string }

interface PlotReaderProps {
  count: number;
  page: number;
  width: number;
  minHeight: number;
  label: string;
  headOf: (index: number) => string;
  rowsOf: (index: number) => ReadoutRow[];
  layout: { width: number; right: number; x: (index: number) => number; indexAt: (x: number) => number } | null;
  plotRef: React.Ref<HTMLDivElement>;
  children: (hover: number | null) => React.ReactNode;
}

export function PlotReader({ count, page, width, minHeight, label, headOf, rowsOf, layout, plotRef, children }: PlotReaderProps): React.ReactElement {
  const [at, setAt] = useState<number | null>(null);
  const last = count - 1;
  const hover = at === null ? null : Math.min(at, last);
  const spoken = hover ?? last;

  const read = (event: React.PointerEvent<HTMLElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (layout && rect.width > 0) setAt(layout.indexAt(((event.clientX - rect.left) / rect.width) * layout.width));
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>): void => {
    const steps: Record<string, number> = {
      ArrowLeft: spoken - 1, ArrowRight: spoken + 1, ArrowDown: spoken - 1, ArrowUp: spoken + 1,
      PageDown: spoken - page, PageUp: spoken + page, Home: 0, End: last,
    };
    if (event.ctrlKey || event.metaKey || event.altKey || isComposingKey(event.nativeEvent) || !(event.key in steps)) return;
    setAt(Math.max(0, Math.min(last, steps[event.key])));
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <Box
      ref={plotRef}
      className={styles.plot}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={spoken}
      aria-valuetext={`${headOf(spoken)} ${rowsOf(spoken).map((row) => `${row.label} ${row.value}`).join(', ')}`}
      data-own-swipe
      onPointerDown={read}
      onPointerMove={read}
      onPointerLeave={() => setAt(null)}
      onPointerCancel={() => setAt(null)}
      onBlur={() => setAt(null)}
      onKeyDown={onKeyDown}
      style={{ minHeight }}
    >
      {children(hover)}
      {hover !== null && layout && width > 0 && (
        <Stack gap={2} className={styles.readout} style={layout.x(hover) > layout.width / 2 ? { left: 4 } : { right: layout.width - layout.right + 4 }}>
          <Text fz="var(--font-size-sm)" fw={700} c="var(--text-primary)" className={styles.numbers}>{headOf(hover)}</Text>
          {rowsOf(hover).map((row) => (
            <Group key={row.label} justify="space-between" gap={16} wrap="nowrap">
              <Group gap={6} wrap="nowrap">
                {row.line && <span className="stock-key" data-line={row.line} />}
                <Text component="span" fz="var(--font-size-sm)" c="var(--text-muted)">{row.label}</Text>
              </Group>
              <Text component="span" fz="var(--font-size-sm)" fw={600} c="var(--text-primary)" className={styles.numbers}>{row.value}</Text>
            </Group>
          ))}
        </Stack>
      )}
    </Box>
  );
}
