import { parseBotPlatform } from '../../shared/types';
import type { BotPlatform, FlowDefinition, SkillInstance } from '../../shared/types';

const VARIABLE = /^\{\{\s*(?:var\.)?([^}\s]+)\s*\}\}$/;

function namedPlatform(flow: FlowDefinition, step: SkillInstance): BotPlatform | null {
  const raw = (step.config.platform ?? '').trim();
  const key = VARIABLE.exec(raw)?.[1];
  return parseBotPlatform(key ? flow.variables?.find((variable) => variable.key === key)?.value : raw);
}

export function flowsSendingThrough(platform: BotPlatform, flows: readonly FlowDefinition[]): FlowDefinition[] {
  return flows.filter((flow) => flow.enabled && flow.steps.some((step) => {
    if (step.type !== 'bot') return false;
    const named = namedPlatform(flow, step);
    if (named) return named === platform;
    return platform === 'telegram' && [flow.trigger, ...(flow.extraTriggers ?? [])].some((trigger) => trigger && trigger.type !== 'bot');
  }));
}
