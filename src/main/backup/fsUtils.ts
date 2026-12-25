import * as path from 'node:path';
import { statSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import { fdir } from 'fdir';
import type { CategoryDef } from './manifest';

export const OUTPUTS_MAX_FOLDER_DEPTH = 8;

export function isBackupConversationPath(relativePath: string): boolean {
  const segments = relativePath.split(/[\\/]/);
  if (segments.length === 0 || segments.length > OUTPUTS_MAX_FOLDER_DEPTH + 1) return false;
  if (segments.some((segment) => !segment || segment.startsWith('.') || segment.includes(':'))) return false;
  return (segments.at(-1) ?? '').toLowerCase().endsWith('.md');
}

export interface WalkedFile {
  abs: string;
  rel: string;
}

export function isMissing(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | null)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

export async function isThere(target: string): Promise<boolean> {
  try {
    await fs.stat(target);
    return true;
  } catch (err: unknown) {
    if (isMissing(err)) return false;
    throw err;
  }
}

function walk(dir: string, filter: ((relativePath: string) => boolean) | undefined, strict: boolean): WalkedFile[] {
  try {
    statSync(dir);
  } catch (err: unknown) {
    if (!strict || isMissing(err)) return [];
    throw err;
  }
  const crawler = new fdir().withRelativePaths();
  const rels = (strict ? crawler.withErrors() : crawler).crawl(dir).sync();
  const out: WalkedFile[] = [];
  for (const rawRel of rels) {
    const rel = rawRel.replace(/\\/g, '/');
    if (filter && !filter(rel)) continue;
    out.push({ abs: path.join(dir, rel), rel });
  }
  return out;
}

export function walkDirFiles(dir: string, filter?: (relativePath: string) => boolean): WalkedFile[] {
  return walk(dir, filter, true);
}

export function itemsInFile(def: CategoryDef, text: string): number {
  if (!def.list) return 1;
  try {
    const parsed: unknown = JSON.parse(text);
    return Array.isArray(parsed) ? parsed.length : 1;
  } catch {
    return 1;
  }
}

export async function countCategoryItems(def: CategoryDef): Promise<number> {
  const source = await def.resolveSource();
  if (def.kind === 'dir') return walk(source, def.fileFilter, false).length;
  if (!(await isThere(source).catch(() => false))) return 0;
  return itemsInFile(def, def.list ? await fs.readFile(source, 'utf-8').catch(() => '') : '');
}

export function safeResolveWithin(rootDir: string, rel: string): string | null {
  const root = path.resolve(rootDir);
  const dest = path.resolve(root, rel);
  if (dest !== root && !dest.startsWith(root + path.sep)) return null;
  return dest;
}
