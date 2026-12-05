import { SKILLS_WITHOUT_OUTPUT_KEY } from '../../../../shared/flowSkillSchema';
import type { SkillInstance, SkillType } from '../../../../shared/types';

const UI_HIDDEN_OUTPUT: SkillType[] = ['bot', 'loop'];

export function stepHasOutput(step: SkillInstance): boolean {
  if (step.type === 'clipboard') return step.config.action !== 'write';
  return !SKILLS_WITHOUT_OUTPUT_KEY.includes(step.type) && !UI_HIDDEN_OUTPUT.includes(step.type);
}
