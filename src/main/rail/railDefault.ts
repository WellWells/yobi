import type { Config } from '../configTypes';
import { isTaiwanUser } from '../userRegion';

export function taiwanRailDefaultOn(systemLanguages: readonly string[], cfg: Pick<Config, 'locale' | 'localeSetByUser'>): boolean {
  return isTaiwanUser(systemLanguages, cfg);
}

export function decideTaiwanRailDefault(
  cfg: Pick<Config, 'taiwanRailEnabled' | 'locale' | 'localeSetByUser'>,
  systemLanguages: readonly string[],
): { taiwanRailEnabled: boolean } | null {
  if (typeof cfg.taiwanRailEnabled === 'boolean') return null;
  return { taiwanRailEnabled: taiwanRailDefaultOn(systemLanguages, cfg) };
}
