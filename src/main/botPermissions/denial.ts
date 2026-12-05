import { builtinFlowRight } from '../../shared/builtinFlowRight';
import { t } from '../i18n';

type BotDeniedCapability = 'agent' | 'web' | 'download' | 'analyze';

export function botAccessDeniedText(strings: Record<string, string>, capability: BotDeniedCapability): string {
  return t(strings, 'bot.access.denied', { capability: t(strings, `bot.access.cap.${capability}`) });
}

export function botFlowDeniedText(strings: Record<string, string>, flowId: string, input: string): string {
  return botAccessDeniedText(strings, builtinFlowRight(flowId, input) ?? 'download');
}
