import { fillTemplate } from '../../../../shared/fillTemplate';
import { stepProgressText } from '../../../../shared/stepProgress';
import { researchPhaseBrief } from '../../utils/agentTrace';
import type { FlowExecutionLog, SkillInstance, SkillType } from '../../../../shared/types';

const NEW_ONLY_STEPS = new Set<SkillType>(['rss', 'scraper', 'youtube_subs', 'x_posts', 'ptt_board']);

export function stepProgressNote(
  log: Pick<FlowExecutionLog, 'progress'> | undefined,
  flowRunning: boolean,
  t: (key: string) => string,
): string | undefined {
  if (!log?.progress || !flowRunning) return undefined;
  if (!('phase' in log.progress)) return researchPhaseBrief(log.progress, t);
  const { title, detail } = stepProgressText(log.progress, t);
  const { percent } = log.progress;
  return [percent === null ? '' : `${percent}%`, title, detail].filter(Boolean).join(' · ');
}

export function stepReadNote(
  step: Pick<SkillInstance, 'type'>,
  log: Pick<FlowExecutionLog, 'error' | 'read'> | undefined,
  t: (key: string) => string,
): string | undefined {
  if (!log?.read || log.error) return undefined;
  const { count, won, toCheck, failed } = log.read;
  if (failed) return t('flow.step.run.readFailed');
  if (toCheck) return fillTemplate(t('flow.step.run.invoicesToCheck'), { count: String(count), won: String(won ?? 0), toCheck: String(toCheck) });
  if (won !== undefined) return fillTemplate(t('flow.step.run.invoices'), { count: String(count), won: String(won) });
  if (count > 0) return fillTemplate(t('flow.step.run.read'), { count: String(count) });
  return t(NEW_ONLY_STEPS.has(step.type) ? 'flow.step.run.readNoneNew' : 'flow.step.run.readNone');
}

export function stepRunNote(
  step: Pick<SkillInstance, 'type'>,
  log: Pick<FlowExecutionLog, 'status' | 'output' | 'error' | 'note' | 'read'> | undefined,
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
  return stepReadNote(step, log, t);
}
