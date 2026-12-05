import { lineAccountName, type NamedLineAccount } from '../../shared/lineAccountName';
import { getLangCache, t } from '../i18n';

export function shownAccountName(a: NamedLineAccount): string {
  const strings = getLangCache();
  return lineAccountName(a, (key) => t(strings, key));
}
