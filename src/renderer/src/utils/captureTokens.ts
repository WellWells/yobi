import { formatTokenCount, sumTurnUsage, usageFromMeta, type TokenUsage } from '../../../shared/tokenEstimate';
import type { TurnMeta } from '../../../shared/conversationDoc';
import { fillTemplate } from '../../../shared/fillTemplate';

type Translate = (key: string) => string;

function label(usage: TokenUsage, key: string, t: Translate): string {
  const prefix = usage.exact ? '' : '~';
  return `${prefix}${fillTemplate(t(key), { total: formatTokenCount(usage.input + usage.output) })}`;
}

export function turnTokenLabel(meta: TurnMeta, t: Translate): string | undefined {
  const usage = usageFromMeta(meta);
  return usage ? label(usage, 'chat.tokens.label', t) : undefined;
}

export function totalTokenLabel(turns: readonly { meta: TurnMeta }[], t: Translate): string | undefined {
  const usage = sumTurnUsage(turns);
  return usage ? label(usage, 'chat.tokens.conversationTotal', t) : undefined;
}
