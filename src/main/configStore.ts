import { existsSync, renameSync } from 'node:fs';
import * as path from 'node:path';
import Store from 'electron-store';

export interface StoreRecoveryNotice {
  file: string;
  backupFile: string | null;
  detail: string;
}

const notices: StoreRecoveryNotice[] = [];

export function takeStoreRecoveryNotices(): StoreRecoveryNotice[] {
  return notices.splice(0, notices.length);
}

function quarantine(filePath: string): string | null {
  if (!existsSync(filePath)) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = filePath.replace(/\.json$/, `.corrupt-${stamp}.json`);
  try {
    renameSync(filePath, target);
    return target;
  } catch {
    return null;
  }
}

export function openStoreWithRecovery<T extends Record<string, any>>(
  name: string,
  cwd: string,
  defaults: T,
): Store<T> {
  try {
    return new Store<T>({ name, cwd, defaults });
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    const moved = quarantine(path.join(cwd, `${name}.json`));
    notices.push({
      file: `${name}.json`,
      backupFile: moved ? path.basename(moved) : null,
      detail,
    });
    return new Store<T>({ name, cwd, defaults });
  }
}
