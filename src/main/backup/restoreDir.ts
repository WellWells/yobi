import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import type AdmZip from 'adm-zip';
import { sendLog } from '../helpers';
import type { CategoryDef } from './manifest';
import { safeResolveWithin, walkDirFiles } from './fsUtils';

export interface IncomingFile {
  dest: string;
  data: Buffer;
}

interface MovedFile {
  original: string;
  aside: string;
}

export class RestoreStrandedError extends Error {
  constructor(cause: unknown, readonly holding: string) {
    super(`${cause instanceof Error ? cause.message : String(cause)}; some original files are still in ${holding}`);
    this.name = 'RestoreStrandedError';
  }
}

export function readIncomingFiles(zip: AdmZip, def: CategoryDef, targetDir: string): IncomingFile[] {
  const root = path.resolve(targetDir);
  const prefix = `${def.zipPrefix}/`;
  const files: IncomingFile[] = [];
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const name = entry.entryName.replace(/\\/g, '/');
    if (!name.startsWith(prefix)) continue;
    if (def.fileFilter && !def.fileFilter(name.slice(prefix.length))) continue;
    const dest = safeResolveWithin(root, name.slice(prefix.length));
    if (!dest || dest === root) continue;
    files.push({ dest, data: entry.getData() });
  }
  return files;
}

function holdingDirFor(root: string): string {
  return path.join(path.dirname(root), `.${path.basename(root)}.restore-${randomBytes(6).toString('hex')}`);
}

async function moveAside(root: string, holding: string, filter: CategoryDef['fileFilter'], moved: MovedFile[]): Promise<void> {
  for (const file of walkDirFiles(root, filter)) {
    const aside = path.join(holding, file.rel);
    await fs.mkdir(path.dirname(aside), { recursive: true });
    await fs.rename(file.abs, aside);
    moved.push({ original: file.abs, aside });
  }
}

async function mkdirRecorded(dir: string, created: string[]): Promise<void> {
  const missing: string[] = [];
  for (let at = dir; ; at = path.dirname(at)) {
    const stat = await fs.stat(at).catch(() => null);
    if (stat) break;
    missing.unshift(at);
    if (path.dirname(at) === at) break;
  }
  created.push(...missing);
  await fs.mkdir(dir, { recursive: true });
}

async function writeIncoming(incoming: IncomingFile[], written: string[], created: string[]): Promise<void> {
  for (const file of incoming) {
    await mkdirRecorded(path.dirname(file.dest), created);
    written.push(file.dest);
    await fs.writeFile(file.dest, file.data);
  }
}

async function rollBack(moved: MovedFile[], written: string[], created: string[]): Promise<boolean> {
  for (const dest of [...written].reverse()) await fs.rm(dest, { force: true }).catch(() => undefined);
  for (const dir of [...created].reverse()) await fs.rmdir(dir).catch(() => undefined);
  let complete = true;
  for (const file of [...moved].reverse()) {
    try {
      await fs.mkdir(path.dirname(file.original), { recursive: true });
      await fs.rename(file.aside, file.original);
    } catch {
      complete = false;
    }
  }
  return complete;
}

async function pruneEmptyDirs(dir: string): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const child = path.join(dir, entry.name);
    await pruneEmptyDirs(child);
    if ((await fs.readdir(child).catch(() => ['?'])).length === 0) await fs.rmdir(child).catch(() => undefined);
  }
}

export async function replaceDirFiles(targetDir: string, def: CategoryDef, incoming: IncomingFile[]): Promise<void> {
  const root = path.resolve(targetDir);
  const wholeDir = def.replaceMode === 'whole-dir';
  const holding = holdingDirFor(root);
  const moved: MovedFile[] = [];
  const written: string[] = [];
  const created: string[] = [];

  try {
    await moveAside(root, holding, wholeDir ? undefined : def.fileFilter, moved);
    if (wholeDir) await pruneEmptyDirs(root);
    await mkdirRecorded(root, created);
    await writeIncoming(incoming, written, created);
  } catch (err: unknown) {
    if (!(await rollBack(moved, written, created))) throw new RestoreStrandedError(err, holding);
    await fs.rm(holding, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }

  await fs.rm(holding, { recursive: true, force: true }).catch((err: unknown) => {
    sendLog(`⚠️ Backup restore could not remove ${holding}: ${err instanceof Error ? err.message : String(err)}`);
  });
  if (wholeDir) await pruneEmptyDirs(root);
}
