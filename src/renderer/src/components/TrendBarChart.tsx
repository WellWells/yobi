import React, { useCallback, useMemo, useState } from 'react';
import { Box, Group, Stack, Text } from '@mantine/core';
import { useElementSize } from '@mantine/hooks';
import { useI18nStore } from '../store/i18nStore';
import { fillTemplate } from '../../../shared/fillTemplate';
import { useHandheld } from '../hooks/useHandheld';
import { useSystemTextScale } from '../styles/systemTextScale';

export interface TrendBarSeries {
  id: string;
  label: string;
  color: string;
  values: number[];
}

interface Props {
  title: string;
  labels: string[];
  series: TrendBarSeries[];
  height?: number;
  totalLabel?: string;
  formatValue?: (value: number) => string;
}

const PAD_RIGHT = 10;
const PAD_TOP = 12;
const PAD_BOTTOM = 22;
const VIEW_W = 520;
const AXIS = { size: 9, room: 30 } as const;
const HANDHELD_AXIS_REM = 0.625;

const MIN_SEGMENT_H = 2.5;
const SEGMENT_GAP = 1;

function formatTick(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function niceAxisMax(value: number): number {
  if (value <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(value));
  const norm = value / pow;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return nice * pow;
}

export function trendChartSummary(
  title: string,
  labels: string[],
  series: TrendBarSeries[],
  t: (key: string) => string,
  locale: string,
): string {
  const parts = series.map((s) => fillTemplate(t('a11y.b.chartSeries'), {
    label: s.label,
    value: s.values.reduce((sum, value) => sum + value, 0).toLocaleString(locale),
  }));
  return fillTemplate(t('a11y.b.chartSummary'), {
    title,
    from: labels[0] ?? '',
    to: labels[labels.length - 1] ?? '',
    parts: new Intl.ListFormat(locale, { type: 'unit' }).format(parts),
  });
}

export const TrendBarChart: React.FC<Props> = ({
  title,
  labels,
  series,
  height = 150,
  totalLabel,
  formatValue = formatTick,
}) => {
  const t = useI18nStore((s) => s.t);
  const locale = useI18nStore((s) => s.locale);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const count = labels.length;

  const handheld = useHandheld();
  const scale = useSystemTextScale();
  const { ref, width } = useElementSize();
  const axisSize = handheld ? HANDHELD_AXIS_REM * 16 * scale : AXIS.size;
  const padLeft = handheld ? axisSize * 3 : AXIS.room;
  const viewW = handheld && width > 0 ? width : VIEW_W;

  const innerW = viewW - padLeft - PAD_RIGHT;
  const innerH = height - PAD_TOP - PAD_BOTTOM;

  const totals = useMemo(
    () => labels.map((_, index) => series.reduce((sum, s) => sum + (s.values[index] ?? 0), 0)),
    [labels, series],
  );
  const maxValue = niceAxisMax(Math.max(0, ...totals));

  const slotW = count > 0 ? innerW / count : innerW;
  const baseY = PAD_TOP + innerH;
  const slotCenter = (index: number): number => padLeft + slotW * (index + 0.5);
  const labelX = (index: number): number => (handheld
    ? Math.min(slotCenter(index), viewW - ((labels[index]?.length ?? 0) * axisSize * 0.6) / 2)
    : slotCenter(index));
  const y = (value: number): number => baseY - (innerH * value) / maxValue;
  const barW = Math.min(slotW * 0.62, 34);

  const handleMouseMove = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || count === 0) return;
    const viewX = ((event.clientX - rect.left) / rect.width) * viewW;
    setHoverIndex(Math.max(0, Math.min(count - 1, Math.floor((viewX - padLeft) / slotW))));
  }, [count, slotW, padLeft, viewW]);

  if (count === 0) return null;

  const labelIndexes = [...new Set([0, Math.floor((count - 1) / 2), count - 1])];
  const tooltipOnLeft = hoverIndex !== null && hoverIndex > (count - 1) / 2;

  return (
    <Box ref={ref} w="100%" pos="relative" onMouseMove={handleMouseMove} onMouseLeave={() => setHoverIndex(null)}>
      <svg
        viewBox={`0 0 ${viewW} ${height}`}
        width="100%"
        role="img"
        aria-label={trendChartSummary(title, labels, series, t, locale)}
        style={{ display: 'block' }}
      >
        {[1, 0.5, 0].map((fraction) => (
          <line
            key={fraction}
            x1={padLeft}
            x2={viewW - PAD_RIGHT}
            y1={y(maxValue * fraction)}
            y2={y(maxValue * fraction)}
            stroke="var(--mantine-color-default-border)"
            strokeWidth={fraction === 0 ? 1 : 0.6}
            strokeDasharray={fraction === 0 ? undefined : '3 4'}
          />
        ))}
        {hoverIndex !== null && (
          <rect
            x={padLeft + slotW * hoverIndex}
            y={PAD_TOP}
            width={slotW}
            height={innerH}
            fill="var(--mantine-color-default-border)"
            opacity={0.25}
          />
        )}
        {labels.map((label, index) => {
          let top = baseY;
          return (
            <g key={label}>
              {series.map((s) => {
                const value = s.values[index] ?? 0;
                if (value <= 0) return null;
                const segH = Math.max(innerH * (value / maxValue), MIN_SEGMENT_H);
                const bottom = top;
                top -= segH + SEGMENT_GAP;
                return (
                  <rect
                    key={s.id}
                    x={padLeft + slotW * index + (slotW - barW) / 2}
                    y={bottom - segH}
                    width={barW}
                    height={segH}
                    rx={1.5}
                    fill={s.color}
                  />
                );
              })}
            </g>
          );
        })}
        {[maxValue, maxValue / 2, 0].map((tickValue, tickIndex) => (
          <text
            key={tickIndex}
            x={padLeft - 5}
            y={y(tickValue) + 3}
            fontSize={axisSize}
            fill="var(--mantine-color-dimmed)"
            textAnchor="end"
          >
            {formatValue(tickValue)}
          </text>
        ))}
        {labelIndexes.map((index) => (
          <text
            key={index}
            x={labelX(index)}
            y={height - 6}
            fontSize={axisSize}
            fill="var(--mantine-color-dimmed)"
            textAnchor="middle"
          >
            {labels[index]}
          </text>
        ))}
      </svg>
      {hoverIndex !== null && (
        <Box
          pos="absolute"
          top={2}
          left={`${(slotCenter(hoverIndex) / viewW) * 100}%`}
          miw={128}
          p="8px 10px"
          style={{
            transform: tooltipOnLeft ? 'translateX(calc(-100% - 12px))' : 'translateX(12px)',
            pointerEvents: 'none',
            zIndex: 10,
            background: 'var(--bg-popup)',
            border: '1px solid var(--mantine-color-default-border)',
            borderRadius: 'var(--mantine-radius-sm)',
            boxShadow: 'var(--shadow-popup)',
          }}
        >
          <Group justify="space-between" gap={16} wrap="nowrap" mb={5}>
            <Text fz="var(--font-size-sm)" fw={700} c="var(--mantine-color-text)">
              {labels[hoverIndex]}
            </Text>
            {totalLabel !== undefined && (
              <Text fz="var(--font-size-sm)" fw={700} style={{ fontVariantNumeric: 'tabular-nums' }}>
                {formatValue(totals[hoverIndex] ?? 0)}
              </Text>
            )}
          </Group>
          <Stack gap={3}>
            {series.map((s) => (
              <Group key={s.id} justify="space-between" gap={16} wrap="nowrap">
                <Group gap={5} wrap="nowrap">
                  <Box w={7} h={7} style={{ borderRadius: '50%', background: s.color, flexShrink: 0 }} />
                  <Text fz="var(--font-size-sm)" c="dimmed">{s.label}</Text>
                </Group>
                <Text fz="var(--font-size-sm)" fw={600} style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {formatValue(s.values[hoverIndex] ?? 0)}
                </Text>
              </Group>
            ))}
          </Stack>
        </Box>
      )}
    </Box>
  );
};
