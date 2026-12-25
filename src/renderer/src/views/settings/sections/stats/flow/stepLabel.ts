import type { SkillType } from '../../../../../../../shared/types';
import { useI18nStore } from '../../../../../store/i18nStore';
import { FORMER_STEP_NAMES } from '../../../../flow/stepSummary/core';

export interface StepLabelParts {
  title: string;
  skill: string | null;
}

export function stepLabelParts(
  label: string,
  skill: string,
  defaultNames: ReadonlyArray<string | undefined>,
): StepLabelParts {
  const own = label.trim();
  const folded = own.toLowerCase();
  const isDefault = !own
    || folded === skill.trim().toLowerCase()
    || defaultNames.some((name) => (name ?? '').trim().toLowerCase() === folded);
  if (isDefault) return { title: skill, skill: null };
  const named = namesWord(folded, skill.trim().toLowerCase());
  return { title: own, skill: named ? null : skill };
}

function isSpacedWordChar(char: string | undefined): boolean {
  if (!char) return false;
  return /[\p{L}\p{N}]/u.test(char) && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(char);
}

function namesWord(text: string, word: string): boolean {
  if (!word) return false;
  const first = word[0];
  const last = word[word.length - 1];
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
    const before = text[at - 1];
    const after = text[at + word.length];
    const startsWord = !(isSpacedWordChar(before) && isSpacedWordChar(first));
    const endsWord = !(isSpacedWordChar(after) && isSpacedWordChar(last));
    if (startsWord && endsWord) return true;
  }
  return false;
}

export function useStepLabelParts(label: string, type: SkillType, t: (key: string) => string): StepLabelParts {
  const key = `flow.skill.${type}`;
  const english = useI18nStore((state) => state.enTranslations[key]);
  return stepLabelParts(label, t(key), [english, ...(FORMER_STEP_NAMES[type] ?? [])]);
}
