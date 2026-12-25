import React from 'react';
import { Stack, Text } from '@mantine/core';
import { Coins } from 'lucide-react';
import { TrendBarChart } from '../../../../components/TrendBarChart';
import { formatTokenCount } from '../../../../../../shared/tokenEstimate';
import { Figure, Legend, LegendItem, StatCard } from './parts';
import type { StatsAggregate } from './aggregate';
import { TOKEN_COLORS } from './colors';

interface Props {
  stats: StatsAggregate;
  t: (key: string) => string;
}

export const TokensCard: React.FC<Props> = ({ stats, t }) => {
  const total = stats.tokens.input + stats.tokens.output;
  if (total === 0) return null;
  return (
    <StatCard icon={<Coins size={15} />} title={t('settings.stats.tokens')} hint={t('settings.stats.tokens.hint')}>
      <Stack gap={16}>
        {}
        <Figure
          value={total.toLocaleString()}
          caption={
            <Text component="span" fz="var(--font-size-sm)" c="dimmed">
              {t('settings.stats.tokens.caption')}
            </Text>
          }
        />
        <TrendBarChart
          title={t('settings.stats.tokens')}
          labels={stats.labels}
          height={148}
          totalLabel={t('settings.stats.tokens.total')}
          formatValue={formatTokenCount}
          series={[
            {
              id: 'input',
              label: t('settings.stats.tokens.input'),
              color: TOKEN_COLORS.input,
              values: stats.tokensByDay.input,
            },
            {
              id: 'output',
              label: t('settings.stats.tokens.output'),
              color: TOKEN_COLORS.output,
              values: stats.tokensByDay.output,
            },
          ]}
        />
        <Legend>
          <LegendItem
            color={TOKEN_COLORS.input}
            label={t('settings.stats.tokens.input')}
            value={stats.tokens.input.toLocaleString()}
            hint={t('settings.stats.tokens.input.hint')}
          />
          <LegendItem
            color={TOKEN_COLORS.output}
            label={t('settings.stats.tokens.output')}
            value={stats.tokens.output.toLocaleString()}
            hint={t('settings.stats.tokens.output.hint')}
          />
        </Legend>
      </Stack>
    </StatCard>
  );
};
