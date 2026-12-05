import * as fs from 'node:fs';
import * as path from 'node:path';

export const RESTART_SENTINEL = 'node_modules/.yobi-dev-restart';

export const RESTART_SOURCES = ['src/main', 'src/preload', 'src/shared'] as const;

export const RESTART_OUTPUTS = ['out/main/index.js', 'out/preload/index.js'] as const;

export function newestMtimeMs(target: string): number {
  let newest = 0;
  const visit = (entry: string): void => {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(entry);
    } catch {
      return;
    }
    if (stat.isDirectory()) {
      for (const child of fs.readdirSync(entry)) visit(path.join(entry, child));
      return;
    }
    if (stat.mtimeMs > newest) newest = stat.mtimeMs;
  };
  visit(target);
  return newest;
}

export function isBuildCurrent(
  sources: readonly string[] = RESTART_SOURCES,
  outputs: readonly string[] = RESTART_OUTPUTS,
): boolean {
  const oldestOutput = Math.min(...outputs.map(newestMtimeMs));
  if (!Number.isFinite(oldestOutput) || oldestOutput === 0) return false;
  return oldestOutput >= Math.max(0, ...sources.map(newestMtimeMs));
}
