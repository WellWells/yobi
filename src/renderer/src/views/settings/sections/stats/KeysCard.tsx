import React, { useMemo } from 'react';
import { Box, Group, Stack, Text, Tooltip } from '@mantine/core';
import { KeyRound } from 'lucide-react';
import { SectionCard, SectionTitle } from '../../components';
import { formatTokenCount } from '../../../../../../shared/tokenEstimate';
import { fillTemplate } from '../../../../../../shared/fillTemplate';
import type { ByokInstanceSnapshot, KeyCacheCounts } from '../../../../../../shared/types';
import { byokModelLabel } from '../../../../../../shared/byokModelLabel';
import { HelpDot } from './parts';
import { OUTCOME_TEXT } from './colors';
import { formatShare, sumCounts } from './aggregate';
import type { StatsAggregate } from './aggregate';
import classes from './stats.module.css';

interface Props {
  stats: StatsAggregate;
  instances: ByokInstanceSnapshot[];
  t: (key: string) => string;
}

interface KeyRow {
  id: string;
  name: string;
  model: string;
  requests: number;
  failures: number;
  cooldowns: number;
  cache: KeyCacheCounts;
  tokens: number;
  share: number;
}

function buildRows(stats: StatsAggregate, instances: ByokInstanceSnapshot[]): KeyRow[] {
  const rows: KeyRow[] = [];
  let total = 0;
  for (const instance of instances) {
    const entry = stats.keys[instance.id];
    if (!entry) continue;
    const requests = sumCounts(entry.requests);
    if (requests === 0) continue;
    total += requests;
    rows.push({
      id: instance.id,
      name: instance.name,
      model: instance.model,
      requests,
      failures: entry.requests.failure + entry.requests.timeout,
      cooldowns: entry.cooldowns,
      cache: entry.cache,
      tokens: entry.tokens.input + entry.tokens.output,
      share: 0,
    });
  }
  for (const row of rows) row.share = total > 0 ? row.requests / total : 0;
  return rows.sort((a, b) => b.requests - a.requests);
}

const Figure: React.FC<{ text: string; color?: string; hint?: string }> = ({ text, color, hint }) => {
  const figure = (
    <Text
      fz="var(--font-size-sm)"
      fw={color ? 600 : 400}
      c={color ?? 'dimmed'}
      style={{ fontVariantNumeric: 'tabular-nums', cursor: hint ? 'help' : undefined, whiteSpace: 'nowrap' }}
    >
      {text}
    </Text>
  );
  if (!hint) return figure;
  return <Tooltip label={hint} multiline maw={320} position="top">{figure}</Tooltip>;
};

export const KeysCard: React.FC<Props> = ({ stats, instances, t }) => {
  const rows = useMemo(() => buildRows(stats, instances), [stats, instances]);
  if (rows.length === 0) return null;

  return (
    <SectionCard>
      <Group gap={7} align="center" mb={10} wrap="nowrap">
        <SectionTitle icon={<KeyRound size={15} />} label={t('settings.stats.keys')} mb={0} />
        <HelpDot hint={t('settings.stats.keys.hint')} />
      </Group>
      <Box>
        {rows.map((row) => (
          <Stack key={row.id} gap={6} py={10} className={classes.keyRow}>
            <Group justify="space-between" gap={12} wrap="nowrap">
              <Group gap={7} wrap="nowrap" style={{ minWidth: 0 }}>
                <Text fz="var(--font-size-base)" fw={600} c="var(--mantine-color-text)" truncate>
                  {row.name}
                </Text>
                <Text fz="var(--font-size-sm)" c="dimmed" truncate>{byokModelLabel(row.model)}</Text>
              </Group>
              <Group gap={14} wrap="nowrap" style={{ flexShrink: 0 }}>
                {row.cooldowns > 0 && (
                  <Figure
                    text={fillTemplate(t('settings.stats.keys.cooldownCount'), { count: row.cooldowns.toLocaleString() })}
                    color={OUTCOME_TEXT.timeout}
                    hint={t('settings.stats.keys.cooldowns')}
                  />
                )}
                {row.failures > 0 && (
                  <Figure
                    text={fillTemplate(t('settings.stats.keys.failureCount'), { count: row.failures.toLocaleString() })}
                    color={OUTCOME_TEXT.failure}
                  />
                )}
                {row.cache.read > 0 && (
                  <Figure
                    text={fillTemplate(t('settings.stats.keys.cached'), { share: formatShare(row.cache.read, row.cache.input) })}
                    hint={t('settings.stats.keys.cached.hint')}
                  />
                )}
                <Figure text={fillTemplate(t('settings.stats.keys.tokens'), { count: formatTokenCount(row.tokens) })} />
                <Group gap={4} wrap="nowrap" align="baseline" justify="flex-end" style={{ minWidth: 72 }}>
                  <Text
                    fz="var(--font-size-md)"
                    fw={600}
                    c="var(--mantine-color-accent-text)"
                    style={{ fontVariantNumeric: 'tabular-nums' }}
                  >
                    {row.requests.toLocaleString()}
                  </Text>
                  <Text fz="var(--font-size-sm)" c="dimmed">{t('settings.stats.requests.caption')}</Text>
                </Group>
              </Group>
            </Group>
            <Box h={4} bg="var(--mantine-color-bg-tertiary)" style={{ borderRadius: 2 }}>
              <Box
                h={4}
                w={`${Math.max(row.share * 100, 1)}%`}
                bg="var(--mantine-color-accent)"
                style={{ borderRadius: 2 }}
              />
            </Box>
          </Stack>
        ))}
      </Box>
    </SectionCard>
  );
};
