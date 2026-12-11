import type { BotPlatform, FlowVariable, SkillInstance, TriggerConfig } from '../../../../../shared/types';

export type StepSummaryState = 'unset' | 'ok' | 'error' | 'warning';

export interface StepSummary {
  primary: string;
  secondary?: string;
  code?: boolean;
  secondaryCode?: boolean;
  state: StepSummaryState;
  issue?: string;
}

export interface StepSummaryLookup {
  chatName?: (platform: BotPlatform, id: string) => string | undefined;
  calendarName?: (id: string) => string | undefined;
  skillName?: (name: string) => string | undefined;
  mcpServerName?: (server: string) => string | undefined;
  mcpToolTitle?: (server: string, tool: string) => string | undefined;
}

export interface StepSummaryContext {
  t: (key: string) => string;
  index: number;
  steps: readonly SkillInstance[];
  modelLabel?: (step: SkillInstance) => string | undefined;
  variables?: readonly FlowVariable[];
  triggers?: readonly TriggerConfig[];
  locale?: string;
  lookup?: StepSummaryLookup;
}

export type Summarizer = (step: SkillInstance, ctx: StepSummaryContext) => StepSummary;
