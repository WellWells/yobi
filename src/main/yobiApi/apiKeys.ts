import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { YobiApiKey } from '../../shared/yobiApi';

const NAME_MAX = 40;

export function hashApiKey(key: string): string {
  return createHash('sha256').update(key, 'utf8').digest('hex');
}

export function shortcutKeyOf(key: string): string {
  return `yobi_${createHmac('sha256', key).update('yobi-shortcut').digest('base64url')}`;
}

export function shownName(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
}

export function freeName(name: string, keys: readonly YobiApiKey[]): string {
  const taken = new Set(keys.map((key) => key.name));
  let free = name;
  for (let next = 2; taken.has(free); next += 1) free = `${name} ${next}`;
  return free;
}

export type KeyGrant = Pick<YobiApiKey, 'kind' | 'access' | 'person' | 'plainOk' | 'password'>;

export function createApiKey(name: unknown, grant: KeyGrant = {}): { key: string; entry: YobiApiKey } {
  const key = `yobi_${randomBytes(32).toString('base64url')}`;
  return {
    key,
    entry: {
      id: randomUUID(),
      name: shownName(name) || 'iPhone',
      keyHash: hashApiKey(key),
      ...(grant.access === 'full' ? { askHash: hashApiKey(shortcutKeyOf(key)) } : {}),
      ...grant,
      createdAt: new Date().toISOString(),
    },
  };
}

function isHashOf(kept: string | undefined, hash: Buffer): boolean {
  const bytes = Buffer.from(kept ?? '', 'hex');
  return bytes.length === hash.length && timingSafeEqual(bytes, hash);
}

export function apiKeyOf(keys: readonly YobiApiKey[], key: string): YobiApiKey | null {
  if (!key) return null;
  const hash = Buffer.from(hashApiKey(key), 'hex');
  return keys.find((entry) => isHashOf(entry.keyHash, hash)) ?? null;
}

export function askOnly({ access: _access, ...entry }: YobiApiKey): YobiApiKey {
  return entry;
}

export function askKeyOf(keys: readonly YobiApiKey[], key: string): YobiApiKey | null {
  if (!key) return null;
  const hash = Buffer.from(hashApiKey(key), 'hex');
  const found = keys.find((entry) => isHashOf(entry.access ? entry.askHash : entry.keyHash, hash));
  return found ? askOnly(found) : null;
}
