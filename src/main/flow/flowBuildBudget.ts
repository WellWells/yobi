import { REPAIR_EXCERPT_MAX_CHARS } from '../../shared/flowSkillSchema';
import { preparePromptForProvider } from '../providers';

export type RepairPromptBuilder = (excerptMax: number) => string;

function fits(prompt: string, providerUrl: string): boolean {
  return !preparePromptForProvider(prompt, providerUrl).truncated;
}

export function fitRepairExcerpt(build: RepairPromptBuilder, providerUrl: string): number | null {
  if (fits(build(REPAIR_EXCERPT_MAX_CHARS), providerUrl)) return REPAIR_EXCERPT_MAX_CHARS;
  if (!fits(build(0), providerUrl)) return null;
  let fitting = 0;
  let over = REPAIR_EXCERPT_MAX_CHARS;
  while (over - fitting > 1) {
    const middle = Math.floor((fitting + over) / 2);
    if (fits(build(middle), providerUrl)) fitting = middle;
    else over = middle;
  }
  return fitting;
}
