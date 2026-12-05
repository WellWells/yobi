import { isDesktopBuiltinFlowId } from '../../../../../shared/builtinFlows';
import { hasSimplifiedChinese } from '../../../../../shared/simplifiedHint';
import { suggestTranslation, type TranslateLanguage } from '../../../../../shared/translateLanguages';

export interface TurnTranslateOffer {
  suggestion: TranslateLanguage | null;
  traditional: boolean;
}

const NO_OFFER: TurnTranslateOffer = { suggestion: null, traditional: false };

export function turnTranslateOffer(
  response: string, uiLocale: string, command: string | undefined, translated: boolean,
): TurnTranslateOffer {
  if (translated || (command && isDesktopBuiltinFlowId(command))) return NO_OFFER;
  const traditional = uiLocale === 'zh-TW' && hasSimplifiedChinese(response);
  return { suggestion: traditional ? null : suggestTranslation(response, uiLocale), traditional };
}
