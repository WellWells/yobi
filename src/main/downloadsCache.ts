import { app } from 'electron';
import { mkdtempSync } from 'node:fs';
import type { Stats } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { DOWNLOADS_SUBFOLDER, downloadsKeepMs, normalizeDownloadsKeep } from '../shared/downloads';
import { writeFileAtomic } from './atomicWrite';
import { config } from './config';
import { Mutex } from './flow/lanes';
import { sendLog } from './helpers';

const DAY_MS = 24 * 60 * 60_000;
const FIRST_SWEEP_MS = 60_000;
const SWEEP_INTERVAL_MS = 60 * 60_000;
const SAVED_SLACK_MS = 2_000;

interface LedgerEntry {
  path: string;
  size: number;
  savedAt: number;
  source?: string;
}

let ledgerOverride: string | null = null;
let testLedger: string | null = null;
const lock = new Mutex();

export function yobiDownloadsDir(): string {
  return path.join(app.getPath('downloads'), DOWNLOADS_SUBFOLDER);
}

export function setDownloadsLedgerPath(file: string | null): void {
  ledgerOverride = file;
}

export function downloadsLedgerPath(): string {
  if (ledgerOverride) return ledgerOverride;
  if (process.env.VITEST) {
    testLedger ??= path.join(mkdtempSync(path.join(os.tmpdir(), 'yobi-test-dlcache-')), 'downloads-cache.json');
    return testLedger;
  }
  return path.join(app.getPath('userData'), 'downloads-cache.json');
}

function insideYobiDownloads(file: string): boolean {
  const rel = path.relative(path.resolve(yobiDownloadsDir()), path.resolve(file));
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function asYobiLeftIt(stat: Stats, entry: LedgerEntry): boolean {
  return stat.isFile() && stat.size === entry.size && stat.mtimeMs <= entry.savedAt + SAVED_SLACK_MS;
}

function asEntries(value: unknown): LedgerEntry[] {
  const files = (value as { files?: unknown } | null)?.files;
  if (!Array.isArray(files)) return [];
  return files.filter((e): e is LedgerEntry => {
    const r = e as Partial<LedgerEntry> | null;
    return typeof r?.path === 'string' && typeof r.size === 'number' && typeof r.savedAt === 'number'
      && (r.source === undefined || typeof r.source === 'string');
  });
}

async function readLedger(): Promise<LedgerEntry[]> {
  try {
    return asEntries(JSON.parse(await fs.readFile(downloadsLedgerPath(), 'utf8')));
  } catch {
    return [];
  }
}

async function writeLedger(entries: LedgerEntry[]): Promise<void> {
  await fs.mkdir(path.dirname(downloadsLedgerPath()), { recursive: true });
  await writeFileAtomic(downloadsLedgerPath(), JSON.stringify({ files: entries }));
}

export function currentDownloadsKeepMs(): number | null {
  return downloadsKeepMs(normalizeDownloadsKeep(config.downloadsKeep));
}

export async function recordDownloads(files: readonly string[], now = Date.now(), source?: string): Promise<void> {
  const wanted = files.filter(insideYobiDownloads).map((file) => path.resolve(file));
  if (wanted.length === 0) return;
  const added: LedgerEntry[] = [];
  for (const file of wanted) {
    try {
      added.push({ path: file, size: (await fs.stat(file)).size, savedAt: now, ...(source ? { source } : {}) });
    } catch {
    }
  }
  if (added.length === 0) return;
  await lock.runExclusive(async () => {
    const entries = await readLedger();
    const before = new Map(entries.map((e) => [e.path, e]));
    const paths = new Set(added.map((e) => e.path));
    const kept = entries.filter((e) => !paths.has(e.path));
    const noted = added.map((e) => {
      const was = before.get(e.path);
      return e.source || !was?.source || was.size !== e.size ? e : { ...e, source: was.source };
    });
    await writeLedger([...kept, ...noted]);
  });
}

export async function findSourcedDownload(
  source: string,
  folder?: string,
  now = Date.now(),
): Promise<{ path: string; size: number; inFolder: boolean } | null> {
  const keepMs = currentDownloadsKeepMs();
  const wanted = folder ? path.resolve(folder) : null;
  const candidates = (await readLedger())
    .filter((e) => e.source === source && insideYobiDownloads(e.path) && (keepMs === null || now - e.savedAt < keepMs))
    .map((entry) => ({ entry, inFolder: wanted !== null && path.dirname(path.resolve(entry.path)) === wanted }))
    .sort((a, b) => Number(b.inFolder) - Number(a.inFolder) || b.entry.savedAt - a.entry.savedAt);
  for (const { entry, inFolder } of candidates) {
    try {
      if (asYobiLeftIt(await fs.stat(entry.path), entry)) return { path: entry.path, size: entry.size, inFolder };
    } catch {
    }
  }
  return null;
}

export async function isCachedDownload(file: string): Promise<boolean> {
  if (!insideYobiDownloads(file)) return false;
  const wanted = path.resolve(file);
  const entry = (await readLedger()).find((e) => e.path === wanted);
  if (!entry) return false;
  try {
    return asYobiLeftIt(await fs.stat(wanted), entry);
  } catch {
    return false;
  }
}

async function removeEmptyFolders(folder: string): Promise<void> {
  for (let dir = folder; insideYobiDownloads(dir); dir = path.dirname(dir)) {
    try {
      await fs.rmdir(dir);
    } catch {
      return;
    }
  }
}

export async function sweepDownloads(now = Date.now()): Promise<number> {
  const keepMs = currentDownloadsKeepMs();
  if (keepMs === null) return 0;
  return lock.runExclusive(async () => {
    const entries = await readLedger();
    const kept: LedgerEntry[] = [];
    let removed = 0;
    for (const entry of entries) {
      if (now - entry.savedAt < keepMs) {
        kept.push(entry);
        continue;
      }
      try {
        const stat = await fs.stat(entry.path);
        if (!asYobiLeftIt(stat, entry) || !insideYobiDownloads(entry.path)) continue;
        await fs.rm(entry.path, { force: true });
        removed++;
        await removeEmptyFolders(path.dirname(entry.path));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') kept.push(entry);
      }
    }
    if (kept.length !== entries.length) await writeLedger(kept);
    if (removed > 0) sendLog(`🧹 [Downloads] Removed ${removed} file(s) older than ${keepMs / DAY_MS} days from ${yobiDownloadsDir()}`);
    return removed;
  });
}

let started = false;

export function startDownloadsSweep(): void {
  if (started) return;
  started = true;
  const sweep = (): void => {
    void sweepDownloads().catch((err: unknown) => {
      sendLog(`⚠️ [Downloads] Cleanup failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  };
  const first = setTimeout(() => {
    sweep();
    const timer = setInterval(sweep, SWEEP_INTERVAL_MS);
    timer.unref?.();
  }, FIRST_SWEEP_MS);
  first.unref?.();
}
