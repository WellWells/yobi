import type { Config } from './configTypes';
import { PROVIDER_URLS } from '../shared/types';
import { isSimplifiedChineseUser } from './userRegion';

export function defaultChatTarget(systemLanguages: readonly string[], cfg: Pick<Config, 'locale' | 'localeSetByUser'>): string {
  return isSimplifiedChineseUser(systemLanguages, cfg) ? PROVIDER_URLS.deepseek : PROVIDER_URLS.gemini;
}

export function decideChatTargetDefault(
  filledIn: boolean,
  systemLanguages: readonly string[],
  cfg: Pick<Config, 'locale' | 'localeSetByUser'>,
): string | null {
  if (!filledIn) return null;
  return defaultChatTarget(systemLanguages, cfg);
}
