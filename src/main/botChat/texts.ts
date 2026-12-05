import { summarizeFlowError } from '../../shared/flowErrorReason';
import type { FlowExecutionResult } from '../../shared/types';
import { localizeUserFacingError, t } from '../i18n';

export function botFlowFailedText(strings: Record<string, string>, result: Pick<FlowExecutionResult, 'error' | 'displayError'>): string {
  const reason = summarizeFlowError(result.displayError ?? localizeUserFacingError(result.error ?? '', strings));
  return reason ? t(strings, 'bot.chat.flowFailedReason', { reason }) : t(strings, 'bot.chat.flowFailed');
}

export function botFlowEndText(strings: Record<string, string>, result: Pick<FlowExecutionResult, 'error' | 'displayError' | 'aborted'>): string {
  return result.aborted ? t(strings, 'bot.chat.flowStopped') : botFlowFailedText(strings, result);
}
