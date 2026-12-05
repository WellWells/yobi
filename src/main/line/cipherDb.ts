import { existsSync } from 'node:fs';
import Database from 'better-sqlite3-multiple-ciphers';
import { LineError } from './errors';
import type { Queryable } from './reader';

const CIPHER_SCHEME = 'aes128cbc';

const WRONG_KEY_SIGNALS = ['not a database', 'hmac', 'file is encrypted', 'encrypted'];
const LOCK_SIGNALS = ['locked', 'busy'];
const ACCESS_SIGNALS = ['permission', 'access is denied', 'cannot open', 'unable to open'];

const HEX_KEY = /^[0-9a-f]+$/i;

function openReadonly(dbPath: string, key: string, hex = false): Database.Database {
  if (hex && !HEX_KEY.test(key)) throw new LineError('DB_UNREADABLE', 'The history key is not hex.');
  const db = new Database(dbPath, { readonly: true });
  db.pragma(`cipher='${CIPHER_SCHEME}'`);
  db.pragma(hex ? `hexkey='${key}'` : `key='${key}'`);
  return db;
}

export function probeKey(dbPath: string, key: string): boolean {
  try {
    const db = openReadonly(dbPath, key);
    try {
      db.prepare('SELECT count(*) FROM sqlite_master').get();
    } finally {
      db.close();
    }
    return true;
  } catch {
    return false;
  }
}

export function preflightDbAccess(dbPath: string): void {
  if (!existsSync(dbPath)) throw new LineError('DB_NOT_FOUND', `LINE database not found: ${dbPath}`);
  try {
    const db = openReadonly(dbPath, '0'.repeat(32));
    try {
      db.prepare('SELECT count(*) FROM sqlite_master').get();
    } finally {
      db.close();
    }
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err).toLowerCase();
    if (WRONG_KEY_SIGNALS.some((s) => msg.includes(s))) return;
    if (LOCK_SIGNALS.some((s) => msg.includes(s))) throw new LineError('DB_LOCKED', 'The LINE database is locked.');
    if (ACCESS_SIGNALS.some((s) => msg.includes(s))) throw new LineError('DB_ACCESS', 'Cannot open the LINE database (permission/handle).');
    throw new LineError('DB_ACCESS', 'Unexpected error opening the LINE database.');
  }
}

export interface EncryptedHandle {
  queryable: Queryable;
  close(): void;
}

export function openEncryptedQueryable(dbPath: string, key: string, opts: { hex?: boolean } = {}): EncryptedHandle {
  const db = openReadonly(dbPath, key, opts.hex === true);
  const queryable: Queryable = {
    all: (sql, params = []) => db.prepare(sql).all(...(params as [])) as Record<string, unknown>[],
    get: (sql, params = []) => db.prepare(sql).get(...(params as [])) as Record<string, unknown> | undefined,
    register: (name, fn) => { (db as unknown as { function: (n: string, f: (...a: unknown[]) => unknown) => void }).function(name, fn); },
  };
  return { queryable, close: () => db.close() };
}
