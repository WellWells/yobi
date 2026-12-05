import type { Config } from '../configTypes';
import { isTaiwanUser } from '../userRegion';

export function pttConnectorDefaultOn(systemLanguages: readonly string[], cfg: Pick<Config, 'locale' | 'localeSetByUser'>): boolean {
  return isTaiwanUser(systemLanguages, cfg);
}

export function decidePttConnectorDefault(
  cfg: Pick<Config, 'pttConnectorEnabled' | 'locale' | 'localeSetByUser'>,
  systemLanguages: readonly string[],
): { pttConnectorEnabled: boolean } | null {
  if (typeof cfg.pttConnectorEnabled === 'boolean') return null;
  return { pttConnectorEnabled: pttConnectorDefaultOn(systemLanguages, cfg) };
}
