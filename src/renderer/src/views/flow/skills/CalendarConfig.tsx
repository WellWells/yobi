import React from 'react';
import { Stack, Text } from '@mantine/core';
import { AppNumberInput } from '../../../components/AppNumberInput';
import { CalendarPicker } from '../../../components/CalendarPicker';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { ToggleSwitch } from '../../../components/ToggleSwitch';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import {
  CALENDAR_STEP_RANGES, DEFAULT_CALENDAR_MAX_EVENTS, DEFAULT_CALENDAR_MINUTES, MAX_CALENDAR_MAX_EVENTS, MAX_CALENDAR_MINUTES,
} from '../../../../../shared/calendars';
import type { CalendarStepRange } from '../../../../../shared/calendars';
import type { SkillConfigProps } from './types';

export function calendarRange(raw: string | undefined): CalendarStepRange {
  return CALENDAR_STEP_RANGES.find((range) => range === raw) ?? 'today';
}

export const CalendarConfig: React.FC<SkillConfigProps> = ({ step, onChange, t }) => {
  const range = calendarRange(step.config.range);

  return (
    <Stack gap="xs">
      <CalendarPicker
        value={(step.config.calendar ?? '').trim()}
        onChange={(calendar) => onChange({ ...step.config, calendar })}
        t={t}
        label={t('flow.skill.calendar.calendar')}
        hint={t('flow.skill.calendar.calendar.hint')}
      />

      <SelectDropdown
        label={t('flow.skill.calendar.range')}
        options={CALENDAR_STEP_RANGES.map((item) => ({ value: item, label: t(`flow.skill.calendar.range.${item}`) }))}
        value={range}
        onChange={(next) => onChange({ ...step.config, range: next })}
        size="sm"
      />
      {range === 'days' && (
        <AppNumberInput
          label={t('flow.skill.calendar.days')}
          value={step.config.days ?? '7'}
          onChange={(v) => onChange({ ...step.config, days: v === '' ? '' : String(v) })}
          size="sm"
          w={160}
          min={1}
          max={31}
          step={1}
          allowDecimal={false}
          allowNegative={false}
        />
      )}
      {range === 'soon' && (
        <Stack gap={4}>
          <AppNumberInput
            label={t('flow.skill.calendar.minutes')}
            value={step.config.minutes ?? String(DEFAULT_CALENDAR_MINUTES)}
            onChange={(v) => onChange({ ...step.config, minutes: v === '' ? '' : String(v) })}
            size="sm"
            w={160}
            min={1}
            max={MAX_CALENDAR_MINUTES}
            step={1}
            allowDecimal={false}
            allowNegative={false}
          />
          <Text fz="xs" c="var(--text-muted)">{t('flow.skill.calendar.minutes.hint')}</Text>
        </Stack>
      )}
      <AppNumberInput
        label={t('flow.skill.calendar.maxEvents')}
        value={step.config.maxEvents ?? String(DEFAULT_CALENDAR_MAX_EVENTS)}
        onChange={(v) => onChange({ ...step.config, maxEvents: v === '' ? '' : String(v) })}
        size="sm"
        w={160}
        min={1}
        max={MAX_CALENDAR_MAX_EVENTS}
        step={1}
        allowDecimal={false}
        allowNegative={false}
      />

      <ToggleSwitch
        label={t('flow.skill.calendar.emitFailFlag')}
        size="sm"
        checked={step.config.emitFailFlag === 'true'}
        onChange={(e) => onChange({ ...step.config, emitFailFlag: e.currentTarget.checked ? 'true' : 'false' })}
      />
      {step.config.emitFailFlag === 'true' && (
        <Text fz="xs" c="var(--text-muted)">
          {fillTemplate(t('flow.skill.calendar.emitFailFlag.hint'), { flag: `{{${step.outputKey}.isFailed}}` })}
        </Text>
      )}

      <Text fz="xs" c="var(--text-muted)">
        {fillTemplate(t('flow.skill.calendar.outputHint'), {
          list: `{{${step.outputKey}}}`,
          text: `{{${step.outputKey}.text}}`,
          count: `{{${step.outputKey}.count}}`,
        })}
      </Text>
    </Stack>
  );
};
