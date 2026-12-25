import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { PAIR_CODE_LENGTH } from '../../shared/yobiApi';
import type { WebPairRequest } from '../../shared/webApp';
import { RefusedRequest } from './apiHttp';
import type { KeyGrant } from './apiKeys';

export const PAIRING_MS = 10 * 60_000;
export const PAIR_WRONG_CODES = 5;
export const ICON_MS = 30 * 60_000;
const ICONS_PER_KEY = 5;

interface Open {
  id: string;
  token: Buffer;
  code: Buffer | null;
  grant: KeyGrant;
  where: string;
  expiresAt: number;
  wrong: number;
}

interface Icon {
  keyId: string;
  key: string;
  expiresAt: number;
}

export type SignedIn = { pairing: string; grant: KeyGrant } | { key: string };

function hash(text: string): Buffer {
  return createHash('sha256').update(text, 'utf8').digest();
}

function newToken(): string {
  return randomBytes(16).toString('base64url');
}

export class Pairing {
  private open: Open | null = null;
  spent: string | null = null;
  private readonly icons = new Map<string, Icon>();

  constructor(private readonly now: () => number = Date.now, private readonly onSpent: () => void = () => undefined) {}

  begin(grant: KeyGrant, where: string): { id: string; token: string; code: string; expiresAt: string } {
    const token = newToken();
    const code = String(randomInt(10 ** PAIR_CODE_LENGTH)).padStart(PAIR_CODE_LENGTH, '0');
    const id = randomUUID();
    const expiresAt = this.now() + PAIRING_MS;
    this.open = { id, token: hash(token), code: hash(code), grant, where, expiresAt, wrong: 0 };
    return { id, token, code, expiresAt: new Date(expiresAt).toISOString() };
  }

  end(id?: string): void {
    if (!id || this.open?.id === id) this.open = null;
  }

  keepOnlyAt(where: string): void {
    if (this.open?.where !== where) this.open = null;
    if (!where) this.icons.clear();
  }

  icon(keyId: string, key: string): string {
    for (const [token, { expiresAt }] of this.icons) if (expiresAt <= this.now()) this.icons.delete(token);
    const mine = [...this.icons].filter(([, icon]) => icon.keyId === keyId).map(([token]) => token);
    for (const token of mine.slice(0, Math.max(0, mine.length - ICONS_PER_KEY + 1))) this.icons.delete(token);
    const token = newToken();
    this.icons.set(hash(token).toString('hex'), { keyId, key, expiresAt: this.now() + ICON_MS });
    return token;
  }

  forget(keyId: string): void {
    for (const [token, icon] of this.icons) if (icon.keyId === keyId) this.icons.delete(token);
  }

  signIn({ token, code }: WebPairRequest): SignedIn {
    if (this.open && this.open.expiresAt <= this.now()) this.open = null;
    const { open } = this;
    if (typeof token === 'string' && token) {
      const given = hash(token);
      if (open && timingSafeEqual(given, open.token)) return this.use(open);
      const icon = this.icons.get(given.toString('hex'));
      this.icons.delete(given.toString('hex'));
      if (!icon || icon.expiresAt <= this.now()) throw new RefusedRequest(403, 'pair_wrong');
      return { key: icon.key };
    }
    const typed = typeof code === 'string' ? code.normalize('NFKC').replace(/[\s-]/g, '') : '';
    if (!typed) throw new RefusedRequest(403, 'pair_wrong');
    if (!open?.code) throw new RefusedRequest(410, 'pair_over');
    if (timingSafeEqual(hash(typed), open.code)) return this.use(open);
    open.wrong += 1;
    if (open.wrong < PAIR_WRONG_CODES) throw new RefusedRequest(403, 'pair_wrong');
    open.code = null;
    this.spent = open.id;
    this.onSpent();
    throw new RefusedRequest(410, 'pair_over');
  }

  private use({ id, grant }: Open): SignedIn {
    this.open = null;
    return { pairing: id, grant };
  }
}

export function deviceName(userAgent: string, say: (key: string) => string): string {
  const browser = (['Edg', 'Firefox', 'Chrome'] as const).find((name) => userAgent.includes(name))?.replace('Edg', 'Edge');
  if (/iPhone|iPod/.test(userAgent)) return 'iPhone';
  if (/iPad/.test(userAgent)) return 'iPad';
  if (/Macintosh/.test(userAgent)) return browser ? `${browser} · Mac` : 'iPad / Mac';
  if (/Windows NT/.test(userAgent)) return browser ? `${browser} · Windows` : 'Windows';
  if (/Android/.test(userAgent)) return say(/Mobile/.test(userAgent) ? 'api.device.androidPhone' : 'api.device.androidTablet');
  if (/CrOS/.test(userAgent)) return 'Chromebook';
  if (/Linux/.test(userAgent)) return browser ? `${browser} · Linux` : 'Linux';
  return say('api.device.other');
}
