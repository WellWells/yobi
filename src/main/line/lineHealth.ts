import type { LineAccountInfo } from './lineAccountResolve';
import { sameUserAs } from './lineSameUser';
import type { LineStatusReport } from './lineStatus';
import type { NativeFollowState } from './nativeAccountsContract';

const FAILING_AFTER_MS = 3 * 60_000;

export function followFailing(follow: NativeFollowState | undefined, now: number): boolean {
  if (!follow?.lastError) return false;
  return follow.lastOkAt === undefined || now - follow.lastOkAt > FAILING_AFTER_MS;
}

export type LineAccountState = 'current' | 'behind' | 'maybe_behind' | 'not_running' | 'signed_out' | 'unreadable';

export interface LineAccountHealth {
  id: string;
  kind: 'pc' | 'native';
  state: LineAccountState;
  newestMessageAt?: string;
  signsInAgain?: boolean;
  standIn?: string;
}

export interface LineHealthSource {
  list(): Promise<LineAccountInfo[]>;
  follows(): Promise<NativeFollowState[]>;
  status(id: string): Promise<LineStatusReport>;
  pcStaleSince(): Promise<number | null>;
  now(): number;
}

export async function lineHealth(source: LineHealthSource): Promise<LineAccountHealth[]> {
  const [accounts, follows] = await Promise.all([source.list(), source.follows().catch(() => [])]);
  const rows = await Promise.all(accounts.map(async (account): Promise<LineAccountHealth> => {
    const status = await source.status(account.id).catch(() => null);
    return {
      id: account.id,
      kind: account.kind,
      state: account.kind === 'pc' ? await pcState(source, status) : loginState(account, follows, source.now()),
      ...(status?.newest_message_at ? { newestMessageAt: status.newest_message_at } : {}),
      ...(account.autoRelogin ? { signsInAgain: true } : {}),
    };
  }));
  return rows.map((row, i) => {
    if (row.state !== 'signed_out' && row.kind !== 'pc') return row;
    const other = sameUserAs(accounts[i], accounts);
    const standIn = other && rows.find((r) => r.id === other.id && r.state === 'current');
    return standIn ? { ...row, state: 'signed_out', standIn: standIn.id } : row;
  });
}

async function pcState(source: LineHealthSource, status: LineStatusReport | null): Promise<LineAccountState> {
  if (!status) return 'unreadable';
  if (status.signed_out) return 'signed_out';
  if (!status.line_running) return 'not_running';
  return (await source.pcStaleSince()) === null ? 'current' : 'maybe_behind';
}

function loginState(account: LineAccountInfo, follows: readonly NativeFollowState[], now: number): LineAccountState {
  const follow = follows.find((f) => f.account === account.id);
  if (account.signedOut || account.ended || follow?.ended) return 'signed_out';
  return follow?.running && !followFailing(follow, now) ? 'current' : 'behind';
}
