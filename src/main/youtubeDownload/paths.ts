import { app } from 'electron';
import { mkdtempSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

let dataDirOverride: string | null = null;
let testDataDir: string | null = null;

export function setYtdlDataDir(dir: string | null): void {
  dataDirOverride = dir;
}

export function ytdlDataDir(): string {
  if (dataDirOverride) return dataDirOverride;
  if (process.env.VITEST) {
    testDataDir ??= mkdtempSync(path.join(os.tmpdir(), 'yobi-test-ytdl-'));
    return testDataDir;
  }
  return app.getPath('userData');
}

export function ytdlToolsRoot(): string {
  return path.join(ytdlDataDir(), 'tools', 'ytdl');
}

export const MANAGED_DIRS = { ytdlp: 'yt-dlp', ffmpeg: 'ffmpeg' } as const;

export const VERSION_FILE = 'version.txt';

export { isInsideDir } from '../managedTools/paths';
