import { languageForLocale } from './localeLanguage';
import { dominantScript, languageScript, uiTargetLanguage } from './translateLanguages';
import type { Script } from './translateLanguages';

const SCRIPT_LANGUAGES: Partial<Record<Script, string>> = {
  han: 'Chinese, in the same characters (Traditional or Simplified) as the question',
  kana: 'Japanese',
  hangul: 'Korean',
};

const JAPANESE_HIRAGANA_SHARE = 0.15;

function hiraganaShare(text: string): number {
  let hiragana = 0;
  let cjk = 0;
  for (const char of text) {
    if (/\p{Script=Hiragana}/u.test(char)) hiragana += 1;
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(char)) cjk += 1;
  }
  return cjk === 0 ? 0 : hiragana / cjk;
}

function writtenScript(text: string, minUnits?: number): Script | null {
  const script = dominantScript(text, minUnits);
  if (script === 'kana' && hiraganaShare(text) < JAPANESE_HIRAGANA_SHARE) return 'han';
  return script;
}

function askedScript(words: string, locale: string): Script {
  return writtenScript(words, 0) ?? languageScript(uiTargetLanguage(locale));
}

export function answerScript(words: string, locale: string, uiLanguage: boolean): Script {
  return uiLanguage ? languageScript(uiTargetLanguage(locale)) : askedScript(words, locale);
}

export const UNLESS_ASKED_OTHERWISE = ', unless the question itself asks for another language';

export const ASKED_LANGUAGE_FIRST = 'If the question names a language for the answer, write in that one.';

export function answerLanguageFor(words: string, locale: string, uiLanguage = false): string {
  if (uiLanguage) return languageForLocale(locale);
  const script = askedScript(words, locale);
  if (script === languageScript(uiTargetLanguage(locale))) return languageForLocale(locale);
  return SCRIPT_LANGUAGES[script] ?? 'the language the question is written in';
}

export function answeredInAnotherLanguage(answer: string, words: string, locale: string, uiLanguage = false): boolean {
  const written = writtenScript(answer);
  if (written === null) return false;
  return written !== answerScript(words, locale, uiLanguage);
}
