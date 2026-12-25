import type React from 'react';
import type { FlowVariable, SkillInstance, SkillType, TriggerConfig } from '../../../../../shared/types';
import type { StepDraftButtonRender } from '../StepDraftButton';

export interface SkillConfigProps {
  step: SkillInstance;
  onChange: (config: Record<string, string>) => void;
  t: (k: string) => string;
  flowId?: string;
  flowVariables?: FlowVariable[];
  flowTrigger?: TriggerConfig;
  insertData?: React.ReactNode;
  draftButton?: StepDraftButtonRender;
}

export const INSERT_DATA_IN_FORM: ReadonlySet<SkillType> = new Set<SkillType>(['llm']);

export const NO_INSERT_DATA: ReadonlySet<SkillType> = new Set<SkillType>(['power', 'delay', 'sysinfo', 'comment', 'telegram_read', 'calendar', 'x_trends']);

export type SkillConfigEditor = React.FC<SkillConfigProps>;
export type SkillConfigEditorMap = Record<SkillType, SkillConfigEditor>;
