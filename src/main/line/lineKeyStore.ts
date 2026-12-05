import { DATA_KEY_LINE_DB, getDataKey, setDataKey } from '../dataKeyStore';

export function loadStoredLineKey(): string {
  return getDataKey(DATA_KEY_LINE_DB);
}

export function rememberLineKey(key: string): Promise<void> {
  return setDataKey(DATA_KEY_LINE_DB, key);
}

export function forgetStoredLineKey(): Promise<void> {
  return setDataKey(DATA_KEY_LINE_DB, '');
}
