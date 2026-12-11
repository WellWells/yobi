import { LineError } from './errors';

export interface LineAccountInfo {
  id: string;
  kind: 'pc' | 'native';
  me: string;
  email: string;
  name: string;
  label: string;
  handle: string;
  signedOut: boolean;
  conflict: boolean;
  autoRelogin?: boolean;
  ended?: boolean;
  reloginAt?: number;
}

type Tier = (a: LineAccountInfo, target: string, index: number) => boolean;

const lower = (s: string): string => s.toLowerCase();

const TIERS: readonly Tier[] = [
  (_a, t, i) => String(i + 1) === t,
  (a, t) => a.kind === 'pc' && (t === 'pc' || t === 'ide'),
  (a, t) => a.kind === 'native' && a.me === t,
  (a, t) => a.email !== '' && lower(a.email) === lower(t),
  (a, t) => a.label !== '' && a.label === t,
  (a, t) => a.label !== '' && lower(a.label) === lower(t),
  (a, t) => a.label !== '' && t !== '' && lower(a.label).includes(lower(t)),
  (a, t) => a.name !== '' && a.name === t,
  (a, t) => a.name !== '' && lower(a.name) === lower(t),
];

export function accountCandidate(a: LineAccountInfo): Record<string, string> {
  return { account: a.id, handle: a.handle, ...(a.name ? { name: a.name } : {}), ...(a.email ? { email: a.email } : {}) };
}

export function matchLineAccounts(arg: string, accounts: readonly LineAccountInfo[]): LineAccountInfo[] {
  const target = arg.trim();
  for (const matches of TIERS) {
    const found = accounts.filter((a, i) => matches(a, target, i));
    if (found.length > 0) return found;
  }
  return [];
}

export function resolveLineAccount(arg: string, accounts: readonly LineAccountInfo[]): LineAccountInfo {
  const target = arg.trim();
  const found = matchLineAccounts(target, accounts);
  if (found.length === 1) return found[0];
  if (found.length > 1) {
    throw new LineError(
      'ACCOUNT_AMBIGUOUS',
      `"${target}" names ${found.length} accounts; give its number, email address or id from line_accounts`,
      found.map(accountCandidate),
    );
  }
  if ((target === 'pc' || target === 'ide') && process.platform !== 'win32') {
    throw new LineError('UNSUPPORTED_PLATFORM', 'LINE for PC (pc) works on Windows only; on this system Yobi reads line-cli\'s own logins');
  }
  throw new LineError('ACCOUNT_NOT_FOUND', `no account "${target}"; line_accounts lists them`);
}
