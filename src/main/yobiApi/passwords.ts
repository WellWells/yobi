import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { ScryptOptions } from 'node:crypto';
import { LOGIN_NAME_MAX, PASSWORD_MAX, loginNameOf, passwordOf } from '../../shared/yobiApi';
import type { YobiLogin } from '../../shared/yobiApi';
import { RefusedRequest } from './apiHttp';

const COST = { N: 2 ** 16, r: 8, p: 2 } as const;
const HASH_BYTES = 32;
export const LOGIN_HASH = /^scrypt\$65536\$8\$2\$([A-Za-z0-9_-]{22})\$([A-Za-z0-9_-]{43})$/;

const SOURCE_TRIES = 10;
const SOURCE_MS = 15 * 60_000;
const ACCOUNT_TRIES = 30;
const ACCOUNT_MS = 60 * 60_000;
const COUNTED_MAX = 10_000;
const IN_LINE_MAX = 8;

function derive(password: string, salt: Buffer): Promise<Buffer> {
  const options: ScryptOptions = { ...COST, maxmem: 256 * COST.N * COST.r };
  return new Promise((resolve, reject) => {
    scrypt(passwordOf(password), salt, HASH_BYTES, options, (err, hash) => (err ? reject(err) : resolve(hash)));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derive(password, salt);
  return `scrypt$${COST.N}$${COST.r}$${COST.p}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

const NOBODY = `scrypt$${COST.N}$${COST.r}$${COST.p}$${randomBytes(16).toString('base64url')}$${randomBytes(HASH_BYTES).toString('base64url')}`;

async function isPassword(password: string, kept: string): Promise<boolean> {
  const [, salt, hash] = LOGIN_HASH.exec(kept) ?? [];
  if (!salt || !hash) return false;
  return timingSafeEqual(await derive(password, Buffer.from(salt, 'base64url')), Buffer.from(hash, 'base64url'));
}

export class Passwords {
  private readonly tries = new Map<string, number[]>();
  private line: Promise<unknown> = Promise.resolve();
  private inLine = 0;

  constructor(private readonly logins: () => readonly YobiLogin[], private readonly now: () => number = Date.now) {}

  async signIn(name: string, password: string, source: string | null): Promise<YobiLogin> {
    const asked = loginNameOf(name);
    if (!asked || asked.length > LOGIN_NAME_MAX || !password || password.length > PASSWORD_MAX) throw new RefusedRequest(403, 'login_wrong');
    const counted = this.count(`from ${source ?? 'somewhere'}`, `for ${asked}`);
    const right = await this.inTurn(async () => {
      const found = this.logins().find((login) => loginNameOf(login.name) === asked);
      const matches = await isPassword(password, found?.hash ?? NOBODY);
      return found && matches && this.logins().some(({ hash, person }) => hash === found.hash && person === found.person) ? found : null;
    });
    if (!right) throw new RefusedRequest(403, 'login_wrong');
    counted();
    return right;
  }

  private count(from: string, account: string): () => void {
    const now = this.now();
    for (const [who, times] of this.tries) {
      if (now - (times.at(-1) ?? 0) > (who.startsWith('for ') ? ACCOUNT_MS : SOURCE_MS)) this.tries.delete(who);
    }
    const recent = (who: string, within: number): number[] => (this.tries.get(who) ?? []).filter((at) => now - at <= within);
    const [bySource, byAccount] = [recent(from, SOURCE_MS), recent(account, ACCOUNT_MS)];
    if (bySource.length >= SOURCE_TRIES || byAccount.length >= ACCOUNT_TRIES || this.tries.size >= COUNTED_MAX) throw new RefusedRequest(429, 'login_wait');
    bySource.push(now);
    byAccount.push(now);
    this.tries.set(from, bySource);
    this.tries.set(account, byAccount);
    return () => {
      for (const who of [from, account]) {
        const times = this.tries.get(who);
        const mine = times?.indexOf(now) ?? -1;
        if (times && mine >= 0) times.splice(mine, 1);
      }
    };
  }

  private async inTurn<T>(work: () => Promise<T>): Promise<T> {
    if (this.inLine >= IN_LINE_MAX) throw new RefusedRequest(503, 'busy', { 'retry-after': '5' });
    this.inLine += 1;
    const mine = this.line.then(work, work);
    this.line = mine.catch(() => undefined);
    try {
      return await mine;
    } finally {
      this.inLine -= 1;
    }
  }
}
