import { app } from 'electron';
import { mkdtempSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

let testConfigDir: string | null = null;

function getTestConfigDir(): string {
  testConfigDir ??= mkdtempSync(path.join(os.tmpdir(), 'yobi-test-config-'));
  return testConfigDir;
}

export function getConfigDir(): string {
  if (app.isPackaged) return app.getPath('userData');
  if (process.env.VITEST) return getTestConfigDir();
  return path.resolve('.');
}

export function getConfigPath(): string {
  return path.join(getConfigDir(), 'config.json');
}
