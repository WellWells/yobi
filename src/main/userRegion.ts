import type { Config } from './configTypes';
import type { LinkRecognitionRegion } from '../shared/linkRecognition';

const TAIWAN_CHINESE = /^zh-(tw|hant-tw)$/iu;

export function isTaiwanUser(systemLanguages: readonly string[], cfg: Pick<Config, 'locale' | 'localeSetByUser'>): boolean {
  const first = systemLanguages[0]?.trim() ?? '';
  if (TAIWAN_CHINESE.test(first)) return true;
  return cfg.localeSetByUser && cfg.locale === 'zh-TW';
}

const SIMPLIFIED_CHINESE = /^zh-(cn|sg|hans(-[a-z]{2})?)$/iu;

export function isSimplifiedChineseUser(systemLanguages: readonly string[], cfg: Pick<Config, 'locale' | 'localeSetByUser'>): boolean {
  const first = systemLanguages[0]?.trim() ?? '';
  if (SIMPLIFIED_CHINESE.test(first)) return true;
  return cfg.localeSetByUser && cfg.locale === 'zh-CN';
}

export function userRegion(systemLanguages: readonly string[], cfg: Pick<Config, 'locale' | 'localeSetByUser'>): LinkRecognitionRegion {
  const taiwan = isTaiwanUser(systemLanguages, cfg);
  const first = systemLanguages[0]?.trim().toLowerCase() ?? '';
  const chinese = taiwan || first.startsWith('zh') || cfg.locale.toLowerCase().startsWith('zh');
  return { taiwan, chinese };
}
