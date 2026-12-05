import { safeStorage } from 'electron';

const ENCRYPTED_PREFIX = 'enc:v1:';
const UNAVAILABLE_ON_WRITE = '[config] safeStorage unavailable — secret stored as plaintext. Install libsecret on Linux to enable OS-level encryption.';

let availability: boolean | null = null;
const opened = new Map<string, string>();
const unreadable = new Set<string>();
const sealed = new Map<string, string>();
const sealing = new Map<string, Promise<string>>();
const inFlight = new Set<Promise<unknown>>();

export function isEncryptedSecret(stored: unknown): stored is string {
  return typeof stored === 'string' && stored.startsWith(ENCRYPTED_PREFIX);
}

export function collectEncryptedSecrets(value: unknown, out: Set<string> = new Set()): Set<string> {
  if (isEncryptedSecret(value)) out.add(value);
  else if (Array.isArray(value)) for (const item of value) collectEncryptedSecrets(item, out);
  else if (value && typeof value === 'object') for (const item of Object.values(value)) collectEncryptedSecrets(item, out);
  return out;
}

export async function refreshSecretCipher(): Promise<boolean> {
  availability = await safeStorage.isAsyncEncryptionAvailable().catch(() => false);
  return availability;
}

export function secretCipherAvailable(): boolean {
  return availability === true;
}

export function trackSecretWrite<T>(work: Promise<T>): Promise<T> {
  inFlight.add(work);
  const settle = (): void => {
    inFlight.delete(work);
  };
  work.then(settle, settle);
  return work;
}

export function hasPendingSecretWrites(): boolean {
  return inFlight.size > 0;
}

export async function secretWritesSettled(): Promise<void> {
  while (inFlight.size > 0) await Promise.allSettled([...inFlight]);
}

async function osDecrypt(stored: string): Promise<string> {
  return (await safeStorage.decryptStringAsync(Buffer.from(stored.slice(ENCRYPTED_PREFIX.length), 'base64'))).result;
}

function warnUnavailable(label: string): void {
  console.warn(`[config] safeStorage unavailable — cannot decrypt ${label}. Install libsecret on Linux or check OS keychain access.`);
}

function warnUnreadable(label: string): void {
  console.warn(`[config] Failed to decrypt ${label} — OS keychain may have changed. It will be inaccessible until re-entered.`);
}

async function decryptOne(stored: string): Promise<void> {
  try {
    const result = await osDecrypt(stored);
    opened.set(stored, result);
    unreadable.delete(stored);
    if (!sealed.has(result)) sealed.set(result, stored);
  } catch {
    unreadable.add(stored);
  }
}

export async function openSecrets(value: unknown): Promise<void> {
  const pending = [...collectEncryptedSecrets(value)].filter((stored) => !opened.has(stored));
  if (!(await refreshSecretCipher()) || pending.length === 0) return;
  await Promise.all(pending.map(decryptOne));
}

export function encryptSecret(plaintext: string, options: { fresh?: boolean } = {}): Promise<string> {
  if (!plaintext) return Promise.resolve('');
  if (!options.fresh) {
    const known = sealed.get(plaintext);
    if (known) return Promise.resolve(known);
    const running = sealing.get(plaintext);
    if (running) return running;
  }
  const work = (async (): Promise<string> => {
    if (!(await refreshSecretCipher())) {
      console.warn(UNAVAILABLE_ON_WRITE);
      return plaintext;
    }
    const stored = ENCRYPTED_PREFIX + (await safeStorage.encryptStringAsync(plaintext)).toString('base64');
    sealed.set(plaintext, stored);
    opened.set(stored, plaintext);
    return stored;
  })();
  sealing.set(plaintext, work);
  const settle = (): void => {
    if (sealing.get(plaintext) === work) sealing.delete(plaintext);
  };
  work.then(settle, settle);
  return trackSecretWrite(work);
}

export function sealedToken(plaintext: string): string | null {
  if (!plaintext) return '';
  const known = sealed.get(plaintext);
  if (known) return known;
  if (availability === false) {
    console.warn(UNAVAILABLE_ON_WRITE);
    return plaintext;
  }
  return null;
}

export function decryptTokenChecked(stored: string, label = 'token'): { value: string; failed: boolean } {
  if (!stored) return { value: '', failed: false };
  if (!stored.startsWith(ENCRYPTED_PREFIX)) return { value: stored, failed: false };
  const value = opened.get(stored);
  if (value !== undefined) return { value, failed: false };
  if (!secretCipherAvailable()) {
    warnUnavailable(label);
  } else if (unreadable.has(stored)) {
    warnUnreadable(label);
  } else {
    console.warn(`[config] ${label} was read before it was decrypted — no openSecrets call covered it.`);
  }
  return { value: '', failed: true };
}

export function decryptToken(stored: string, label = 'token'): string {
  return decryptTokenChecked(stored, label).value;
}

export async function openSecretChecked(stored: string, label = 'token'): Promise<{ value: string; failed: boolean }> {
  if (!stored) return { value: '', failed: false };
  if (!stored.startsWith(ENCRYPTED_PREFIX)) return { value: stored, failed: false };
  if (!(await refreshSecretCipher())) {
    warnUnavailable(label);
    return { value: '', failed: true };
  }
  try {
    return { value: await osDecrypt(stored), failed: false };
  } catch {
    warnUnreadable(label);
    return { value: '', failed: true };
  }
}
