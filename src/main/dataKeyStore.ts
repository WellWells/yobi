import type Store from 'electron-store';
import { openStoreWithRecovery } from './configStore';
import { getConfigDir } from './configPaths';
import { decryptToken, decryptTokenChecked, encryptSecret } from './configEncryption';
import { clearSecretFailures, recordSecretFailure } from './secretHealth';

export { DATA_KEY_LINE_DB, DATA_KEY_MOENV } from '../shared/types';

interface DataKeyStoreShape {
  keys: Record<string, string>;
}

let store: Store<DataKeyStoreShape> | null = null;

function getStore(): Store<DataKeyStoreShape> {
  if (!store) {
    store = openStoreWithRecovery<DataKeyStoreShape>('data-keys', getConfigDir(), { keys: {} });
  }
  return store;
}

const unsaved = new Map<string, { value: string }>();

export function getDataKey(name: string): string {
  const pending = unsaved.get(name);
  if (pending) return pending.value;
  const encrypted = getStore().store.keys[name];
  if (!encrypted) return '';
  const { value, failed } = decryptTokenChecked(encrypted, `dataKey.${name}`);
  if (failed) recordSecretFailure({ scope: 'dataKey', id: name, field: 'value', label: name });
  else clearSecretFailures('dataKey', name);
  return value;
}

export async function setDataKey(name: string, value: string): Promise<void> {
  const trimmed = value.trim();
  const write = { value: trimmed };
  unsaved.set(name, write);
  try {
    const encrypted = trimmed ? await encryptSecret(trimmed) : '';
    if (unsaved.get(name) !== write) return;
    const keys = { ...getStore().store.keys };
    if (encrypted) {
      keys[name] = encrypted;
    } else {
      delete keys[name];
    }
    getStore().set('keys', keys);
    clearSecretFailures('dataKey', name);
  } finally {
    if (unsaved.get(name) === write) unsaved.delete(name);
  }
}

export function storedDataKeys(): DataKeyStoreShape {
  return getStore().store;
}

export function clearAllDataKeys(): void {
  unsaved.clear();
  getStore().set('keys', {});
}

export function probeDataKeys(): void {
  for (const name of Object.keys(getStore().store.keys)) getDataKey(name);
}

export async function reEncryptDataKeys(): Promise<void> {
  const start = { ...getStore().store.keys };
  const fresh: Record<string, string> = {};
  for (const [name, encrypted] of Object.entries(start)) {
    const plaintext = decryptToken(encrypted, `dataKey.${name}`);
    if (plaintext) fresh[name] = await encryptSecret(plaintext, { fresh: true });
  }
  const keys = { ...getStore().store.keys };
  let changed = false;
  for (const [name, encrypted] of Object.entries(fresh)) {
    if (keys[name] !== start[name]) continue;
    keys[name] = encrypted;
    changed = true;
  }
  if (changed) getStore().set('keys', keys);
}
