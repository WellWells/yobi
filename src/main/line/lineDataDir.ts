import { join } from 'node:path';

export const LINE_DIR_NAME = 'line';
export const LINE_ACCOUNTS_DIR_NAME = 'accounts';

export function lineAccountDataDir(userData: string, id: string): string | null {
  if (!/^[\w-]+$/.test(id) || id === 'pc') return null;
  return join(userData, LINE_DIR_NAME, LINE_ACCOUNTS_DIR_NAME, id);
}

export async function forgetLineAccountData(id: string): Promise<void> {
  const [{ app }, { rm }] = await Promise.all([import('electron'), import('node:fs/promises')]);
  const dir = lineAccountDataDir(app.getPath('userData'), id);
  if (dir) await rm(dir, { recursive: true, force: true });
}
