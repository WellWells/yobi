import { engineLanguage } from '../translateEngineLanguage';
import { hasReference } from './read';
import type { ActionDef, ActionIssue } from './types';

function unreadable(raw: string | undefined, blankMeans: 'nothing' | 'auto'): boolean {
  const value = (raw ?? '').trim();
  if (!value || hasReference(value)) return false;
  if (blankMeans === 'auto' && value === 'auto') return false;
  return engineLanguage(value) === null;
}

export const TRANSLATE_ACTION = {
  type: 'translate',
  params: [
    {
      key: 'text',
      type: { kind: 'text' },
      required: true,
      model: 'text to translate; may embed {{variables}}',
      labelKey: 'flow.skill.translate.text',
    },
    {
      key: 'to',
      type: { kind: 'text' },
      required: true,
      model: 'target language tag, e.g. "zh-TW", "zh-CN", "en", "ja", "ko"',
      labelKey: 'flow.skill.translate.to',
    },
    {
      key: 'from',
      type: { kind: 'text' },
      model: 'source language tag; blank = automatic detection',
      labelKey: 'flow.skill.translate.from',
    },
    {
      key: 'emitFailFlag',
      type: { kind: 'flag' },
      model: '"true"|"false" — on failure, return empty text and set .isFailed="1" instead of stopping',
      labelKey: 'flow.skill.translate.emitFailFlag',
    },
  ],
  check(config: Readonly<Record<string, string>>): ActionIssue[] {
    const issues: ActionIssue[] = [];
    if (unreadable(config.to, 'nothing')) {
      issues.push({ key: 'to', code: 'translateTarget', problem: 'not a language tag this step reads, e.g. "zh-TW", "en", "ja"' });
    }
    if (unreadable(config.from, 'auto')) {
      issues.push({ key: 'from', code: 'translateSource', problem: 'not a language tag this step reads; leave it blank to detect the language' });
    }
    return issues;
  },
  outputs(config: Readonly<Record<string, string>>): readonly string[] {
    return config.emitFailFlag === 'true' ? ['isFailed'] : [];
  },
} as const satisfies ActionDef;
