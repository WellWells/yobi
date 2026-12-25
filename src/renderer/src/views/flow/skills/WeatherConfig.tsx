import React from 'react';
import { Group, Input, Stack, Text } from '@mantine/core';
import { AppSegmentedControl } from '../../../components/AppSegmentedControl';
import { AppTextInput } from '../../../components/AppTextInput';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { QuickValueButtons } from './QuickValueButtons';
import { forecastRefusal, refusalText } from './lookupChecks';
import type { SkillConfigProps } from './types';
import { paramOf, readEnum } from '../../../../../shared/actions';
import type { ParamKey } from '../../../../../shared/actions';

const UNITS = paramOf('weather', 'units');
const label = (key: ParamKey<'weather'>): string => paramOf('weather', key).labelKey;
const UNIT_VALUES = UNITS.type.kind === 'enum' ? UNITS.type.values : [];

export const WeatherConfig: React.FC<SkillConfigProps> = ({ step, onChange, t }) => {
  const date = step.config.date ?? '';
  const dated = Boolean(date.trim() || (step.config.hours ?? '').trim());
  const refusal = forecastRefusal(step.config);
  const units = readEnum(UNITS, step.config.units).value;

  return (
    <Stack gap="xs">
      <AppTextInput
        label={t(label('location'))}
        placeholder={t('flow.skill.weather.location.placeholder')}
        value={step.config.location ?? ''}
        onChange={(e) => onChange({ ...step.config, location: e.currentTarget.value })}
        size="sm"
      />
      <Group grow gap="xs" align="flex-start">
        <AppTextInput
          label={t(label('date'))}
          placeholder={t('flow.skill.weather.date.placeholder')}
          value={date}
          onChange={(e) => onChange({ ...step.config, date: e.currentTarget.value })}
          size="sm"
          error={refusalText(refusal, 'date', t)}
        />
        <AppTextInput
          label={t(label('hours'))}
          placeholder={t('flow.skill.weather.hours.placeholder')}
          value={step.config.hours ?? ''}
          onChange={(e) => onChange({ ...step.config, hours: e.currentTarget.value })}
          size="sm"
          error={refusalText(refusal, 'hours', t)}
        />
      </Group>
      <QuickValueButtons
        label={t(label('date'))}
        values={[
          { value: '', label: t('flow.summary.weather.now') },
          { value: 'today', label: t('flow.summary.today') },
          { value: 'tomorrow', label: t('flow.summary.tomorrow') },
          { value: '+2', label: fillTemplate(t('flow.summary.daysLater'), { count: '2' }) },
        ]}
        current={date}
        onPick={(value) => onChange({ ...step.config, date: value })}
      />
      {dated && <Text fz="xs" c="var(--text-muted)">{t('flow.skill.weather.forecastFields')}</Text>}
      <Input.Wrapper label={t(label('units'))}>
        <AppSegmentedControl
          value={units}
          onChange={(value) => onChange({ ...step.config, units: value })}
          options={UNIT_VALUES.map((value) => ({ value, label: t(`flow.skill.weather.units.${value}`) }))}
          fullWidth={false}
          size="sm"
        />
      </Input.Wrapper>
      <Text fz="xs" c="var(--text-muted)">{t('flow.skill.weather.source')}</Text>
    </Stack>
  );
};
