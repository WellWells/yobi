import type { FlowDefinition, McpServerView, SkillInstance } from '../../../../../shared/types';
import type { AgentSkillView } from '../../../../../shared/agentSkills';
import { connectorStepNames } from '../connectorStep';
import { llmProviderLabel, type NamedModel } from '../flowCapabilities';
import { flowSkillName } from '../flowSkillChoices';
import { isNamed, stepSummary, type StepSummaryContext } from '../stepSummary';
import type { OutlineRow, RowText } from './outlineModel';

export function commentHeading(step: SkillInstance): { heading: string; rest: string } {
  const lines = (step.config.note ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
  return { heading: lines[0] ?? '', rest: lines.slice(1).join(' ') };
}

export function summaryContext(
  flow: FlowDefinition,
  t: (key: string) => string,
  models: readonly NamedModel[],
  locale: string,
  skills: readonly AgentSkillView[] | null = null,
  servers: readonly McpServerView[] = [],
): Omit<StepSummaryContext, 'index'> {
  return {
    t,
    steps: flow.steps,
    variables: flow.variables ?? [],
    triggers: [flow.trigger, ...(flow.extraTriggers ?? [])],
    locale,
    lookup: {
      ...connectorStepNames(servers, t),
      ...(skills ? { skillName: (name: string) => flowSkillName(skills, name, t) } : {}),
    },
    modelLabel: (step) => (step.config.provider ? llmProviderLabel(step.config.provider, models) : undefined),
  };
}

export function rowText(row: OutlineRow, ctx: Omit<StepSummaryContext, 'index'>): RowText {
  const { step } = row;
  if (step.type === 'comment') {
    const { heading, rest } = commentHeading(step);
    return heading ? { primary: heading, secondary: rest || undefined } : { primary: ctx.t('flow.skill.comment'), state: 'unset' };
  }
  const summary = stepSummary(step, { ...ctx, index: row.index });
  const label = step.label.trim();
  const named = isNamed(step, ctx.t);
  const under = summary.primary === label ? summary.secondary : summary.primary;
  return {
    primary: named ? label : summary.primary,
    secondary: named ? under : summary.secondary,
    state: summary.state,
    issue: summary.issue,
  };
}
