import type { FlowLastRun } from '../../../../shared/flowMetrics';
import { formatRunTime, formatRunTimeShort } from '../../../../shared/flowSchedule';
import { fillTemplate } from '../../../../shared/fillTemplate';

export interface FlowRowStatus {
  tone: 'error' | 'warning' | 'dimmed';
  text: string;
  detail: string[];
}

export interface FlowRowFacts {
  last?: FlowLastRun;
  next?: Date;
}

export function flowRowStatus({ last, next }: FlowRowFacts, t: (key: string) => string): FlowRowStatus | null {
  const lastAt = last ? formatRunTime(t, new Date(last.at)) : '';
  if (last && last.outcome !== 'success') {
    return { tone: 'error', text: t('flow.row.lastFailed'), detail: [...(last.message ? [last.message] : []), lastAt] };
  }
  if (last?.degraded) {
    return { tone: 'warning', text: t('flow.row.lastDegraded'), detail: [...(last.message ? [last.message] : []), lastAt] };
  }
  if (next) return { tone: 'dimmed', text: fillTemplate(t('flow.row.nextRun'), { when: formatRunTimeShort(t, next) }), detail: [] };
  if (last) {
    return { tone: 'dimmed', text: fillTemplate(t('flow.row.lastRan'), { when: formatRunTimeShort(t, new Date(last.at)) }), detail: [] };
  }
  return null;
}
