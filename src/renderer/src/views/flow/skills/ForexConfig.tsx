import React from 'react';
import { ActionIcon, Group, Stack, Text, Tooltip } from '@mantine/core';
import { ArrowRightLeft } from 'lucide-react';
import { AppTextInput } from '../../../components/AppTextInput';
import { AppNumberInput } from '../../../components/AppNumberInput';
import { historyRefusal, refusalText, sameCurrency } from './lookupChecks';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { MAX_HISTORY_YEARS } from '../../../../../shared/lookupDateWindows';
import { FOREX_ACTION, integerType, paramOf, type ParamKey } from '../../../../../shared/actions';
import { marketPeriodPresets } from './StockConfig';
import { QuickValueButtons } from './QuickValueButtons';
import type { SkillConfigProps } from './types';

const PRECISION = integerType(paramOf('forex', 'precision'));

export function forexBase(config: Record<string, string>): string {
  return config.base ?? 'USD';
}

export function forexHistoryError(
  config: Record<string, string>, field: 'period' | 'date', t: (key: string) => string, now: Date = new Date(),
): string | undefined {
  const issue = FOREX_ACTION.check(config).find((candidate) => candidate.key === field);
  if (issue) return fillTemplate(t(`flow.error.${issue.code}`), { value: (config[field] ?? '').trim(), years: String(MAX_HISTORY_YEARS) });
  return refusalText(historyRefusal(config, now), field, t);
}
const label = (key: ParamKey<'forex'>): string => paramOf('forex', key).labelKey;

export const ForexConfig: React.FC<SkillConfigProps> = ({ step, onChange, t }) => {
  const base = step.config.base ?? '';
  const runBase = forexBase(step.config);
  const target = step.config.target ?? '';
  const amount = step.config.amount ?? '';
  const period = step.config.period ?? '';
  const codeError = t('flow.skill.forex.code.error');
  const swapLabel = t('flow.skill.forex.swap');
  const issueOn = (key: ParamKey<'forex'>): boolean => FOREX_ACTION.check(step.config).some((issue) => issue.key === key);

  return (
    <Stack gap="xs">
      <Group gap="xs" align="flex-start" wrap="nowrap">
        <AppTextInput
          style={{ flex: 1 }}
          label={t(label('base'))}
          placeholder="USD"
          value={base}
          onChange={(e) => onChange({ ...step.config, base: e.currentTarget.value })}
          size="sm"
          mono
          error={issueOn('base') ? codeError : undefined}
        />
        <Tooltip label={swapLabel}>
          <ActionIcon
            variant="subtle"
            color="gray"
            mt={26}
            aria-label={swapLabel}
            onClick={() => onChange({ ...step.config, base: target, target: base })}
          >
            <ArrowRightLeft size={14} />
          </ActionIcon>
        </Tooltip>
        <AppTextInput
          style={{ flex: 1 }}
          label={t(label('target'))}
          placeholder="TWD"
          value={target}
          onChange={(e) => onChange({ ...step.config, target: e.currentTarget.value })}
          size="sm"
          mono
          error={issueOn('target') ? codeError : undefined}
        />
      </Group>
      {sameCurrency(runBase, target) && (
        <Text fz="xs" c="var(--warning-text)">{t('flow.skill.forex.sameCurrency')}</Text>
      )}
      <AppTextInput
        label={t(label('amount'))}
        placeholder={t('flow.skill.forex.amount.placeholder')}
        value={amount}
        onChange={(e) => onChange({ ...step.config, amount: e.currentTarget.value })}
        size="sm"
        rightSection={<Text fz="xs" ff="monospace" c="var(--text-muted)">{runBase.toUpperCase().slice(0, 3)}</Text>}
        error={issueOn('amount') ? t('flow.skill.forex.amount.error') : undefined}
      />
      <Group grow gap="xs" align="flex-start">
        <AppTextInput
          label={t(label('period'))}
          placeholder={t('flow.skill.forex.period.placeholder')}
          value={period}
          onChange={(e) => onChange({ ...step.config, period: e.currentTarget.value })}
          size="sm"
          error={forexHistoryError(step.config, 'period', t)}
        />
        <AppTextInput
          label={t(label('date'))}
          placeholder={t('flow.skill.forex.date.placeholder')}
          value={step.config.date ?? ''}
          onChange={(e) => onChange({ ...step.config, date: e.currentTarget.value })}
          size="sm"
          error={forexHistoryError(step.config, 'date', t)}
        />
      </Group>
      <QuickValueButtons
        label={t(label('period'))}
        values={marketPeriodPresets(t)}
        current={period}
        onPick={(value) => onChange({ ...step.config, period: value })}
      />
      <AppNumberInput
        label={t(label('precision'))}
        value={step.config.precision ?? String(PRECISION.fallback)}
        onChange={(v) => onChange({ ...step.config, precision: v === '' ? '' : String(v) })}
        size="sm"
        w={160}
        min={PRECISION.min}
        max={PRECISION.max}
        clampBehavior="strict"
        step={1}
        allowDecimal={false}
        allowNegative={false}
      />
      <Text fz="xs" c="var(--text-muted)">{t('flow.skill.forex.source')}</Text>
    </Stack>
  );
};
