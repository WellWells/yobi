import React, { useEffect, useMemo, useState } from 'react';
import { Group, Stack, Text } from '@mantine/core';
import { Settings } from 'lucide-react';
import { AppButton } from './AppButton';
import { SelectDropdown } from './SelectDropdown';
import { calendarApi } from '../api/electronApi';
import { useAppStore } from '../store/appStore';
import { calendarNameKey } from '../../../shared/calendars';
import { fillTemplate } from '../../../shared/fillTemplate';
import type { CalendarSummary } from '../../../shared/calendars';

const ALL_CALENDARS = '*all';

export function shownCalendar(calendars: readonly CalendarSummary[], value: string, one = false): string {
  const named = calendars.find((calendar) => calendarNameKey(calendar.name) === calendarNameKey(value))?.id;
  if (named) return named;
  if (value || one) return value;
  if (calendars.length > 1) return ALL_CALENDARS;
  return calendars[0]?.id ?? '';
}

export interface CalendarPickerProps {
  value: string;
  onChange: (calendar: string) => void;
  t: (key: string) => string;
  label: string;
  hint: string;
  one?: boolean;
  onBeforeNavigate?: () => void;
}

export const CalendarPicker: React.FC<CalendarPickerProps> = ({ value, onChange, t, label, hint, one = false, onBeforeNavigate }) => {
  const currentView = useAppStore((s) => s.currentView);
  const openSettingsCategory = useAppStore((s) => s.openSettingsCategory);
  const [calendars, setCalendars] = useState<CalendarSummary[] | null>(null);

  useEffect(() => {
    if (currentView !== 'flow') return;
    void calendarApi.list().then(setCalendars);
  }, [currentView]);

  const list = useMemo(() => calendars ?? [], [calendars]);
  const options = useMemo(() => {
    const known = list.map((calendar) => ({
      value: calendar.id,
      label: calendar.account ? fillTemplate(t('flow.skill.calendar.calendar.ofAccount'), { name: calendar.name, account: calendar.account }) : calendar.name,
    }));
    const all = list.length > 1 && !one ? [{ value: ALL_CALENDARS, label: t('flow.skill.calendar.calendar.all') }] : [];
    const matches = list.some((calendar) => calendar.id === value || calendarNameKey(calendar.name) === calendarNameKey(value));
    return value && !matches ? [...all, ...known, { value, label: value }] : [...all, ...known];
  }, [list, value, one, t]);

  if (calendars !== null && calendars.length === 0 && !value) {
    return (
      <Group gap={8} wrap="nowrap" align="center">
        <Text fz="sm" c="var(--warning-text)" style={{ flex: 1 }}>{t('flow.skill.calendar.calendar.none')}</Text>
        <AppButton
          variant="default"
          size="compact-xs"
          leftSection={<Settings size={12} />}
          onClick={() => {
            onBeforeNavigate?.();
            openSettingsCategory('connectors');
          }}
          style={{ flexShrink: 0 }}
        >
          {t('flow.setup.openSettings')}
        </AppButton>
      </Group>
    );
  }
  return (
    <Stack gap={4}>
      <SelectDropdown
        label={label}
        placeholder={t('flow.skill.calendar.calendar.placeholder')}
        options={options}
        value={shownCalendar(list, value, one) || null}
        onChange={(next) => onChange(next === ALL_CALENDARS ? '' : next)}
        size="sm"
      />
      <Text fz="xs" c="var(--text-muted)">{hint}</Text>
    </Stack>
  );
};
