import type { Config } from '../configTypes';
import { isTaiwanUser } from '../userRegion';

const FLAGS = ['taiwanStockEnabled', 'taiwanLifeEnabled'] as const;
type Flag = (typeof FLAGS)[number];

export function decideTwDataDefaults(
  cfg: Pick<Config, Flag | 'locale' | 'localeSetByUser'>,
  systemLanguages: readonly string[],
): Partial<Record<Flag, boolean>> | null {
  const open = FLAGS.filter((flag) => typeof cfg[flag] !== 'boolean');
  if (open.length === 0) return null;
  const on = isTaiwanUser(systemLanguages, cfg);
  return Object.fromEntries(open.map((flag) => [flag, on]));
}
