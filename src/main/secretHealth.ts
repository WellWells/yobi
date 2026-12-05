import { safeStorage } from 'electron';
import type Store from 'electron-store';
import { openStoreWithRecovery } from './configStore';
import { getConfigDir } from './configPaths';
import { encryptSecret, isEncryptedSecret, refreshSecretCipher, secretCipherAvailable, trackSecretWrite } from './configEncryption';
import type { SecretFailure, SecretHealth, SecretKeyState, SecretScope } from '../shared/types';

const CANARY_PLAINTEXT = 'yobi-secret-canary-v1';
const ENCRYPTED_PREFIX = 'enc:v1:';

interface HealthStoreShape {
  canary: string;
}

let store: Store<HealthStoreShape> | null = null;

function getStore(): Store<HealthStoreShape> {
  if (!store) {
    store = openStoreWithRecovery<HealthStoreShape>('secret-health', getConfigDir(), { canary: '' });
  }
  return store;
}

const failures = new Map<string, SecretFailure>();
let keyState: SecretKeyState = 'unknown';
let listener: ((health: SecretHealth) => void) | null = null;

function failureKey(scope: SecretScope, id: string, field: string): string {
  return `${scope} ${id} ${field}`;
}

export function setSecretHealthListener(fn: (health: SecretHealth) => void): void {
  listener = fn;
}

export function isSecretEncryptionAvailable(): boolean {
  return secretCipherAvailable();
}

export function getSecretHealth(): SecretHealth {
  return {
    keyState,
    encryptionAvailable: isSecretEncryptionAvailable(),
    failures: [...failures.values()],
  };
}

function publish(): void {
  listener?.(getSecretHealth());
}

export function recordSecretFailure(failure: SecretFailure): void {
  const key = failureKey(failure.scope, failure.id, failure.field);
  const previous = failures.get(key);
  if (previous && previous.label === failure.label) return;
  failures.set(key, failure);
  publish();
}

async function writeCanary(fresh = false): Promise<void> {
  if (!(await refreshSecretCipher())) return;
  const stored = await encryptSecret(CANARY_PLAINTEXT, { fresh });
  if (isEncryptedSecret(stored)) getStore().set('canary', stored);
}

function adoptCurrentKeyIfClean(): void {
  if (failures.size > 0 || keyState !== 'rotated') return;
  void trackSecretWrite(writeCanary().catch(() => undefined));
  keyState = 'intact';
}

export function clearSecretFailures(scope: SecretScope, id?: string, field?: string): void {
  let changed = false;
  for (const [key, failure] of failures) {
    if (failure.scope !== scope) continue;
    if (id !== undefined && failure.id !== id) continue;
    if (field !== undefined && failure.field !== field) continue;
    failures.delete(key);
    changed = true;
  }
  if (!changed) return;
  adoptCurrentKeyIfClean();
  publish();
}

export function clearAllSecretFailures(): void {
  if (failures.size === 0) return;
  failures.clear();
  adoptCurrentKeyIfClean();
  publish();
}

export async function checkSecretKey(): Promise<{ state: SecretKeyState; shouldReEncrypt: boolean }> {
  if (!(await refreshSecretCipher())) {
    keyState = 'unknown';
    publish();
    return { state: 'unknown', shouldReEncrypt: false };
  }

  const stored = getStore().get('canary');
  if (!stored?.startsWith(ENCRYPTED_PREFIX)) {
    await writeCanary();
    keyState = 'unknown';
    publish();
    return { state: 'unknown', shouldReEncrypt: false };
  }

  const payload = Buffer.from(stored.slice(ENCRYPTED_PREFIX.length), 'base64');
  try {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(payload);
    keyState = result === CANARY_PLAINTEXT ? 'intact' : 'rotated';
    publish();
    return { state: keyState, shouldReEncrypt: keyState === 'intact' && shouldReEncrypt };
  } catch {
    keyState = 'rotated';
    publish();
    return { state: 'rotated', shouldReEncrypt: false };
  }
}

export async function refreshCanary(): Promise<void> {
  await writeCanary(true);
}
