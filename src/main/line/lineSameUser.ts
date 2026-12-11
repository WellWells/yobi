import type { LineAccountInfo } from './lineAccountResolve';
import type { LineStatusReport } from './lineStatus';

export function sameUserAs(info: LineAccountInfo, accounts: readonly LineAccountInfo[]): LineAccountInfo | undefined {
  return info.me ? accounts.find((a) => a.id !== info.id && a.me === info.me) : undefined;
}

export function currentOfUser(rows: readonly LineAccountInfo[], stopped: (a: LineAccountInfo) => boolean): LineAccountInfo | null {
  const me = rows[0]?.me;
  if (!me || rows.some((a) => a.me !== me)) return null;
  return rows.find((a) => a.kind === 'native' && !stopped(a)) ?? rows.find((a) => a.kind === 'pc') ?? null;
}

type Freshness = Pick<LineStatusReport, 'line_running' | 'newest_message_at'>;

export function pcIsCurrent(pc: Freshness, login: Freshness): boolean {
  if (!pc.line_running || !pc.newest_message_at) return false;
  return !login.newest_message_at || Date.parse(pc.newest_message_at) >= Date.parse(login.newest_message_at);
}
