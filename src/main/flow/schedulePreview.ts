import cron from 'node-cron';
import type { SchedulePreview, TriggerConfig } from '../../shared/types';
import {
  hasStructuredSchedule,
  isOnceExpired,
  normalizeCronTrigger,
  resolveScheduleMode,
} from '../../shared/flowSchedule';
import { nextAllowedRuns } from './scheduleRuns';

export function previewSchedule(trigger: TriggerConfig, count = 3): SchedulePreview {
  if (trigger.type !== 'cron') return { runs: [], expression: '' };

  const normalized = hasStructuredSchedule(trigger) ? normalizeCronTrigger(trigger) : trigger;
  const expression = normalized.cronExpression ?? '';
  const mode = resolveScheduleMode(normalized);

  if (mode === 'once' && isOnceExpired(normalized)) {
    return { runs: [], expression, expired: true };
  }

  if (!expression || !cron.validate(expression)) {
    return { runs: [], expression, error: 'invalid-expression' };
  }

  const wanted = mode === 'once' ? 1 : count;
  let task: ReturnType<typeof cron.createTask> | null = null;
  try {
    task = cron.createTask(expression, () => {});
    const runs = nextAllowedRuns(task, normalized, wanted).map((date) => date.toISOString());
    return { runs, expression };
  } catch {
    return { runs: [], expression, error: 'invalid-expression' };
  } finally {
    task?.destroy();
  }
}
