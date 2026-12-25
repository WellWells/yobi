import { hasFatalIssue, skillBodyForAgent, skillCatalogLine, skillTriggerText } from '../../shared/agentSkills';
import type { SkillTokenCost } from '../../shared/agentSkills';
import { IMAGE_OPTIMIZATION_SKILL } from '../../shared/imageTools';
import { estimateTokens } from '../../shared/tokenEstimate';
import type { ReadSkill } from './skillFiles';

export function skillTokenCost(name: string, { parsed }: ReadSkill): SkillTokenCost | undefined {
  if (name === IMAGE_OPTIMIZATION_SKILL || hasFatalIssue(parsed.issues)) return undefined;
  return {
    listed: parsed.modelInvocable ? estimateTokens(skillCatalogLine(name, skillTriggerText(parsed))) : 0,
    loaded: estimateTokens(skillBodyForAgent(parsed.body)),
  };
}
