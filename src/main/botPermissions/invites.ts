import { normalizePairingCodeInput } from '../pairingCodes';

export interface PendingInvite {
  code: string;
  expiresAt: string;
}

export interface InviteStore {
  issue: () => PendingInvite | null;
  list: () => PendingInvite[];
  revoke: (code: string) => boolean;
}

export const MAX_LISTED_INVITES = 20;

const CODE_PATTERN = /^[A-Z0-9]{4,16}$/;

export function inviteRevokePayload(code: string): string {
  return `r:${code}`;
}

export function parseInviteRevokePayload(payload: string): { code: string } | null {
  const [op, code, ...rest] = payload.split(':');
  if (op !== 'r' || rest.length > 0 || !code || !CODE_PATTERN.test(code)) return null;
  return { code };
}

export function localClock(iso: string): string {
  const at = new Date(iso);
  if (!Number.isFinite(at.getTime())) return '';
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
}

export function otherInvites(fresh: PendingInvite | null, codes: readonly PendingInvite[]): PendingInvite[] {
  return codes.filter((entry) => entry.code !== fresh?.code).slice(0, MAX_LISTED_INVITES);
}

export function revokeListedInvite(store: InviteStore, rawCode: string): boolean {
  const code = normalizePairingCodeInput(rawCode);
  const known = store.list().some((entry) => entry.code === code);
  if (known) store.revoke(code);
  return known;
}

const MAX_REMEMBERED = 100;

export class InviteIssuers<Id = number> {
  private readonly issuers = new Map<string, Id>();

  remember(code: string, managerId: Id): void {
    const key = normalizePairingCodeInput(code);
    if (!key) return;
    this.issuers.delete(key);
    this.issuers.set(key, managerId);
    while (this.issuers.size > MAX_REMEMBERED) {
      const oldest = this.issuers.keys().next().value;
      if (oldest === undefined) break;
      this.issuers.delete(oldest);
    }
  }

  take(code: string): Id | undefined {
    const key = normalizePairingCodeInput(code);
    const issuer = this.issuers.get(key);
    this.issuers.delete(key);
    return issuer;
  }
}
