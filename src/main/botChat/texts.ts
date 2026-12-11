import { summarizeFlowError } from '../../shared/flowErrorReason';
import { maskSecrets } from '../../shared/secretMask';
import type { FlowExecutionResult } from '../../shared/types';
import { localizeUserFacingError, t } from '../i18n';

const ADDRESS = /([a-z][a-z0-9+.-]*:\/\/)(?:[^\s/?#"<>\u0080-￿]*@)?([^\s?#"<>　-〿＀-￯]*)([?#][^\s"<>　-〿＀-￯]+)?/gi;

function withoutAddressKeys(text: string): string {
  return text.replace(ADDRESS, (_all, scheme: string, place: string, rest?: string) => `${scheme}${place}${rest ? '?…' : ''}`);
}

export function botFlowFailedText(strings: Record<string, string>, result: Pick<FlowExecutionResult, 'error' | 'displayError'>): string {
  const said = result.displayError ?? localizeUserFacingError(result.error ?? '', strings);
  const reason = summarizeFlowError(maskSecrets(withoutAddressKeys(said), false));
  return reason ? t(strings, 'bot.chat.flowFailedReason', { reason }) : t(strings, 'bot.chat.flowFailed');
}

export function botFlowEndText(strings: Record<string, string>, result: Pick<FlowExecutionResult, 'error' | 'displayError' | 'aborted'>): string {
  return result.aborted ? t(strings, 'bot.chat.flowStopped') : botFlowFailedText(strings, result);
}
