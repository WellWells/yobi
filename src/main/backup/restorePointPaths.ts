import { app } from 'electron';
import { mkdtempSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export const RESTORE_POINTS_DIR_NAME = 'restore-points';

let testDir: string | null = null;

export function restorePointsDir(): string {
  if (process.env.VITEST) {
    testDir ??= mkdtempSync(path.join(os.tmpdir(), 'yobi-test-restore-points-'));
    return testDir;
  }
  return path.join(app.getPath('userData'), RESTORE_POINTS_DIR_NAME);
}
