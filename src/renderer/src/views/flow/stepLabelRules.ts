import type { SkillType } from '../../../../shared/types';

export const ATOMIC_STEPS: SkillType[] = ['restart_app', 'break', 'continue', 'end_loop', 'end_if'];

export const LABELLESS_STEPS: SkillType[] = ['comment'];

export function hasLabelField(type: SkillType): boolean {
  return !ATOMIC_STEPS.includes(type) && !LABELLESS_STEPS.includes(type);
}
