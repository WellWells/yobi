import type { LineAccountView } from '../../../shared/types';
import { lineAccountName } from '../../../shared/lineAccountName';

type T = (key: string) => string;

export { lineAccountName };

export function lineAccountChoice(a: LineAccountView, t: T): string {
  const name = lineAccountName(a, t);
  const parts = [name];
  if (a.kind === 'native' && a.email && a.email !== name) parts.push(a.email);
  if (a.signedOut) parts.push(t(a.sync?.ended ?'settings.lineAccounts.signedOutByLine' : 'settings.lineAccounts.signedOut'));
  return parts.join(' · ');
}
