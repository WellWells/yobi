import type Store from 'electron-store';
import { openStoreWithRecovery } from '../configStore';
import { getConfigDir } from '../configPaths';
import { decryptToken, decryptTokenChecked, encryptSecret, trackSecretWrite } from '../configEncryption';
import { clearSecretFailures, recordSecretFailure } from '../secretHealth';
import { stringMap } from '../../shared/stringMap';
import type { McpAuthRecord } from './mcpTypes';

interface AuthStoreShape {
  records: Record<string, string>;
}

export function serializeAuthRecord(record: McpAuthRecord): string {
  return JSON.stringify(record);
}

export function deserializeAuthRecord(raw: string): McpAuthRecord | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as McpAuthRecord;
  } catch {
    return null;
  }
}

let store: Store<AuthStoreShape> | null = null;

function getStore(): Store<AuthStoreShape> {
  if (!store) {
    store = openStoreWithRecovery<AuthStoreShape>('mcp-auth', getConfigDir(), { records: {} });
  }
  return store;
}

function storedRecords(): Record<string, string> {
  return stringMap(getStore().store.records);
}

const unsaved = new Map<string, McpAuthRecord>();

export function getAuthRecord(serverId: string): McpAuthRecord | null {
  const pending = unsaved.get(serverId);
  if (pending) return pending;
  const encrypted = storedRecords()[serverId];
  if (!encrypted) return null;
  const { value, failed } = decryptTokenChecked(encrypted, `mcp.authRecord (${serverId})`);
  if (failed) recordSecretFailure({ scope: 'mcp', id: serverId, field: 'authRecord', label: '' });
  else clearSecretFailures('mcp', serverId);
  return value ? deserializeAuthRecord(value) : null;
}

async function writeAuthRecord(serverId: string, record: McpAuthRecord): Promise<void> {
  try {
    const encrypted = await encryptSecret(serializeAuthRecord(record));
    if (unsaved.get(serverId) !== record) return;
    getStore().set('records', { ...storedRecords(), [serverId]: encrypted });
  } finally {
    if (unsaved.get(serverId) === record) unsaved.delete(serverId);
  }
}

export function setAuthRecord(serverId: string, record: McpAuthRecord): Promise<void> {
  unsaved.set(serverId, record);
  clearSecretFailures('mcp', serverId);
  return trackSecretWrite(writeAuthRecord(serverId, record));
}

export function clearAuthRecord(serverId: string): void {
  unsaved.delete(serverId);
  clearSecretFailures('mcp', serverId);
  const records = { ...storedRecords() };
  if (!(serverId in records)) return;
  delete records[serverId];
  getStore().set('records', records);
}

export function clearAllAuthRecords(): void {
  unsaved.clear();
  for (const serverId of Object.keys(storedRecords())) {
    clearSecretFailures('mcp', serverId);
  }
  getStore().set('records', {});
}

export function probeAuthRecords(): void {
  for (const serverId of Object.keys(storedRecords())) getAuthRecord(serverId);
}

export function storedAuthRecords(): AuthStoreShape {
  return { records: storedRecords() };
}

export async function reEncryptAuthRecords(): Promise<void> {
  const current = storedRecords();
  const next: Record<string, string> = {};
  for (const [serverId, encrypted] of Object.entries(current)) {
    const plaintext = decryptToken(encrypted, `mcp.authRecord (${serverId})`);
    next[serverId] = plaintext ? await encryptSecret(plaintext, { fresh: true }) : encrypted;
  }
  const latest = { ...storedRecords() };
  for (const [serverId, encrypted] of Object.entries(next)) {
    if (latest[serverId] === current[serverId]) latest[serverId] = encrypted;
  }
  getStore().set('records', latest);
}
