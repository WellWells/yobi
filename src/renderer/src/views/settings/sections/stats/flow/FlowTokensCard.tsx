import React, { useState } from 'react';
import { Box, Group, Stack, Text, UnstyledButton } from '@mantine/core';
import { ChevronRight, Coins } from 'lucide-react';
import { AppButton } from '../../../../../components/AppButton';
import { fillTemplate } from '../../../../../../../shared/fillTemplate';
import { StatCard } from '../parts';
import { formatShare } from '../aggregate';
import type { FlowTokenRow, FlowTokenStats } from './tokens';
import classes from '../stats.module.css';

const TOP_FLOWS = 6;

type Translate = (key: string) => string;

interface Props {
  stats: FlowTokenStats;
  t: Translate;
  onOpen: (flowId: string) => void;
}

const TokenRow: React.FC<{ row: FlowTokenRow; total: number; t: Translate; onOpen: (flowId: string) => void }> = ({
  row, total, t, onOpen,
}) => {
  const figure = (key: string, value: number): React.ReactNode => (
    <Text fz="var(--font-size-sm)" c="dimmed">{fillTemplate(t(key), { count: value.toLocaleString() })}</Text>
  );
  return (
    <Box className={classes.keyRow}>
      <UnstyledButton
        data-flow={row.flowId}
        onClick={() => onOpen(row.flowId)}
        w="100%"
        px={6}
        py={10}
        className={`${classes.legendAction} ${classes.edge}`}
        style={{ borderRadius: 'var(--radius)', display: 'block' }}
      >
        <Group gap={10} wrap="nowrap">
          <Stack gap={6} flex={1} miw={0}>
            <Group justify="space-between" gap={12} wrap="nowrap" className={classes.split}>
              <Text fz="var(--font-size-base)" fw={600} c="var(--mantine-color-text)" truncate>{row.name}</Text>
              <Group gap={14} wrap="nowrap" className={classes.figures}>
                {figure('settings.stats.flow.tokens.runs', row.runs)}
                {figure('settings.stats.flow.tokens.average', row.average)}
                {figure('settings.stats.flow.tokens.total', row.total)}
                <Text fz="var(--font-size-md)" fw={600} c="var(--mantine-color-accent-text)" ta="right" miw={44}>
                  {formatShare(row.total, total)}
                </Text>
              </Group>
            </Group>
            <Box h={4} bg="var(--mantine-color-bg-tertiary)" style={{ borderRadius: 2 }}>
              <Box
                h={4}
                w={`${Math.max((row.total / total) * 100, 1)}%`}
                bg="var(--mantine-color-accent)"
                style={{ borderRadius: 2 }}
              />
            </Box>
          </Stack>
          <Box c="dimmed" style={{ display: 'flex', flexShrink: 0 }}><ChevronRight size={14} /></Box>
        </Group>
      </UnstyledButton>
    </Box>
  );
};

export const FlowTokensCard: React.FC<Props> = ({ stats, t, onOpen }) => {
  const [showAll, setShowAll] = useState(false);
  if (stats.rows.length === 0) return null;
  return (
    <StatCard icon={<Coins size={15} />} title={t('settings.stats.flow.tokens.title')} hint={t('settings.stats.flow.tokens.hint')}>
      {stats.since && (
        <Text fz="var(--font-size-sm)" c="dimmed" mb={4}>
          {fillTemplate(t('settings.stats.flow.tokens.since'), { date: stats.since })}
        </Text>
      )}
      <Box>
        {(showAll ? stats.rows : stats.rows.slice(0, TOP_FLOWS)).map((row) => (
          <TokenRow key={row.flowId} row={row} total={stats.total} t={t} onOpen={onOpen} />
        ))}
        {stats.rows.length > TOP_FLOWS && (
          <Group justify="center" pt={10}>
            <AppButton variant="subtle" size="xs" onClick={() => setShowAll((current) => !current)}>
              {showAll
                ? t('settings.stats.flow.showLess')
                : fillTemplate(t('settings.stats.flow.showAll'), { count: stats.rows.length.toLocaleString() })}
            </AppButton>
          </Group>
        )}
      </Box>
    </StatCard>
  );
};
