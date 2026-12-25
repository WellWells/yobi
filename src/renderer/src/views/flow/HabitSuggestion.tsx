import React, { useEffect, useState } from 'react';
import { Alert, Group, Stack, Text } from '@mantine/core';
import { Clock } from 'lucide-react';
import { AppButton } from '../../components/AppButton';
import { flowMetricsApi, ipcEvents } from '../../api/electronApi';
import { useFlowStore } from '../../store/useFlowStore';
import { useI18nStore } from '../../store/i18nStore';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { hasSchedule, withHabitSchedule, type ScheduleHabit } from '../../../../shared/flowHabits';
import type { FlowDefinition } from '../../../../shared/types';

function clockText(habit: ScheduleHabit): string {
  return `${String(habit.hour).padStart(2, '0')}:${String(habit.minute).padStart(2, '0')}`;
}

export const HabitSuggestion: React.FC<{ flow: FlowDefinition }> = ({ flow }) => {
  const t = useI18nStore((s) => s.t);
  const updateFlow = useFlowStore((s) => s.updateFlow);
  const [habit, setHabit] = useState<ScheduleHabit | null>(null);
  const flowId = flow.id;

  useEffect(() => {
    let alive = true;
    const ask = (): void => {
      void flowMetricsApi.habit(flowId)
        .then((next) => { if (alive) setHabit(next); })
        .catch(() => {});
    };
    setHabit(null);
    ask();
    const off = ipcEvents.onFlowMetricsChanged(ask);
    return () => {
      alive = false;
      off();
    };
  }, [flowId]);

  if (!habit || hasSchedule(flow)) return null;
  const vars = { days: String(habit.days), time: clockText(habit) };
  return (
    <Alert variant="light" icon={<Clock size={14} />} p="xs" data-habit-suggestion>
      <Stack gap={6}>
        <Text fz="sm">{fillTemplate(t(habit.weekdays ? 'flow.habit.weekdays' : 'flow.habit.daily'), vars)}</Text>
        <Text fz="xs" c="dimmed">{t('flow.habit.source')}</Text>
        <Group gap="xs">
          <AppButton size="xs" variant="light" onClick={() => updateFlow({ ...flow, ...withHabitSchedule(flow, habit) })}>
            {t('flow.habit.add')}
          </AppButton>
          <AppButton
            size="xs"
            variant="subtle"
            color="gray"
            onClick={() => {
              setHabit(null);
              void flowMetricsApi.dismissHabit(flowId).catch(() => {});
            }}
          >
            {t('flow.habit.dismiss')}
          </AppButton>
        </Group>
      </Stack>
    </Alert>
  );
};
