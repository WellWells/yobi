import { uiTargetLanguage } from '../../shared/translateLanguages';

export interface EngineLanguage {
  tag: string;
  code: string;
}

const LANGUAGE_TAG = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i;
const MICROSOFT_CODES: Readonly<Record<string, string>> = { 'zh-TW': 'zh-Hant', 'zh-CN': 'zh-Hans', no: 'nb' };

export function engineLanguage(raw: string): EngineLanguage | null {
  const value = raw.trim().replace(/_/g, '-');
  if (!LANGUAGE_TAG.test(value)) return null;
  const lower = value.toLowerCase();
  if (lower === 'zh') return null;
  const tag = lower.startsWith('zh-') ? uiTargetLanguage(lower) : lower.split('-')[0];
  return { tag, code: MICROSOFT_CODES[tag] ?? tag };
}
