import { fillTemplate } from '../../../../shared/fillTemplate';
import type { FlowExecutionLog, SkillInstance } from '../../../../shared/types';

export function stepRunNote(
  step: Pick<SkillInstance, 'type'>,
  log: Pick<FlowExecutionLog, 'status' | 'output' | 'error' | 'note'> | undefined,
  guarded: number | undefined,
  t: (key: string) => string,
): string | undefined {
  if (!log || log.error) return undefined;
  if (log.status === 'skipped') return log.note ? t(`flow.execution.note.${log.note}`) : undefined;
  if (log.status !== 'completed') return undefined;
  if (step.type === 'if') {
    if (log.output === 'true') return t('flow.step.run.ifMet');
    if (log.output === 'false') return fillTemplate(t('flow.step.run.ifNotMet'), { count: String(guarded ?? 0) });
    return undefined;
  }
  if (step.type === 'on_change') {
    return t((log.output ?? '') === '' ? 'flow.step.run.onChangeSame' : 'flow.step.run.onChangePassed');
  }
  if (step.type === 'youtube' && !(log.output ?? '').trim()) return t('flow.skill.youtube.run.noTranscript');
  return undefined;
}
