import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

function sizeIfFile(path: string): number | null {
  try {
    const st = statSync(path);
    return st.isFile() ? st.size : null;
  } catch {
    return null;
  }
}

export function downloadedPath(downloaded: string, recordedSize: number | null, fileSize: number | null): string | undefined {
  if (!downloaded) return undefined;
  const size = recordedSize ?? fileSize;
  if (size === null) return undefined;
  return sizeIfFile(downloaded) === size ? downloaded : undefined;
}

export function localSearchDirs(home: string = homedir(), userProfile: string = process.env.USERPROFILE ?? ''): string[] {
  const dirs: string[] = [];
  if (home) {
    for (const d of ['Downloads', 'Desktop', 'Documents']) dirs.push(join(home, d));
  }
  if (userProfile) {
    let names: string[] = [];
    try {
      names = readdirSync(userProfile);
    } catch {
    }
    const matches = names
      .filter((name) => name.startsWith('OneDrive'))
      .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
    for (const name of matches) dirs.push(join(userProfile, name));
  }
  return dirs;
}

export function probableLocalPath(name: string, size: number | null, dirs: readonly string[] = localSearchDirs()): string | undefined {
  if (size === null) return undefined;
  const base = basename(name);
  for (const dir of dirs) {
    const candidate = join(dir, base);
    if (existsSync(candidate) && sizeIfFile(candidate) === size) return candidate;
  }
  return undefined;
}
