import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createInflateRaw } from 'node:zlib';
import AdmZip from 'adm-zip';
import type { BackupCategoryId } from '../../shared/types';
import { CATEGORY_DEFS } from './manifest';
import type { CategoryDef } from './manifest';

const MIB = 1_048_576;
const GIB = 1_024 * MIB;

export const BACKUP_LIMITS = {
  archiveBytes: 2 * GIB,
  entries: 200_000,
  folderText: 256 * MIB,
  parsedFileBytes: 64 * MIB,
  fileBytes: 2 * GIB,
  totalBytes: 4 * GIB,
} as const;

export type BackupLimits = Record<keyof typeof BACKUP_LIMITS, number>;

export class BackupTooLargeError extends Error {
  constructor(what: string, readonly category?: BackupCategoryId) {
    super(`The backup file is over the limit: ${what}`);
    this.name = 'BackupTooLargeError';
  }
}

function listingCounter(limits: BackupLimits): (name: string) => string | null {
  const listed = new Set<string>();
  let folderText = 0;
  return (name) => {
    if (listed.has(name)) return null;
    for (let at = name.indexOf('/'); at !== -1; at = name.indexOf('/', at + 1)) {
      folderText += at + 1;
      if (folderText > limits.folderText) return 'the folder names';
      listed.add(name.slice(0, at + 1));
    }
    listed.add(name);
    return listed.size > limits.entries ? `more than ${limits.entries} files and folders` : null;
  };
}

export async function openBackup(zipPath: string, limits: BackupLimits = BACKUP_LIMITS): Promise<AdmZip> {
  const { size } = await fs.stat(zipPath);
  if (size > limits.archiveBytes) throw new BackupTooLargeError(`${size} bytes`);
  let count: ReturnType<typeof listingCounter> | null = listingCounter(limits);
  const zip = new AdmZip(zipPath, {
    decoder: {
      efs: true,
      encode: (text) => Buffer.from(text, 'utf8'),
      decode: (bytes) => {
        const name = bytes.toString('utf8');
        const over = count?.(name);
        if (over) throw new BackupTooLargeError(over);
        return name;
      },
    },
  });
  const entries = zip.getEntryCount();
  if (entries > limits.entries) throw new BackupTooLargeError(`${entries} entries`);
  zip.getEntries();
  count = null;
  return zip;
}

export function categoryEntries(zip: AdmZip, def: CategoryDef): { entry: AdmZip.IZipEntry; rel: string }[] {
  if (def.kind === 'file') {
    return [def.zipPrefix, ...(def.companions?.() ?? []).map((file) => path.basename(file))].flatMap((rel) => {
      const entry = zip.getEntry(rel);
      return entry ? [{ entry, rel }] : [];
    });
  }
  const prefix = `${def.zipPrefix}/`;
  return zip.getEntries().flatMap((entry) => {
    const name = entry.entryName.replace(/\\/g, '/');
    if (entry.isDirectory || !name.startsWith(prefix)) return [];
    const rel = name.slice(prefix.length);
    return def.fileFilter && !def.fileFilter(rel) ? [] : [{ entry, rel }];
  });
}

export async function unpackedSize(entry: AdmZip.IZipEntry, allowed: number): Promise<number> {
  let size = 0;
  const count = (bytes: number): void => {
    size += bytes;
    if (size > allowed) throw new BackupTooLargeError(`"${entry.entryName}" unpacks to more than ${allowed} bytes`);
  };
  try {
    const packed = entry.getCompressedData();
    if (entry.header.method !== 8) {
      count(packed.length);
      return size;
    }
    const inflate = createInflateRaw();
    inflate.end(packed);
    for await (const chunk of inflate) count((chunk as Buffer).length);
  } catch (err: unknown) {
    if (err instanceof BackupTooLargeError) throw err;
  }
  return size;
}

function perFileLimit(def: CategoryDef, limits: BackupLimits): number {
  return def.kind === 'file' ? limits.parsedFileBytes : limits.fileBytes;
}

export async function checkUnpackedSize(
  zip: AdmZip, categories: readonly BackupCategoryId[], limits: BackupLimits = BACKUP_LIMITS,
): Promise<void> {
  let left = limits.totalBytes;
  for (const id of categories) {
    const def = CATEGORY_DEFS[id];
    for (const { entry } of categoryEntries(zip, def)) left -= await unpackedSize(entry, Math.min(perFileLimit(def, limits), left));
  }
}

export function packRestorable(zip: AdmZip, categories: readonly BackupCategoryId[], limits: BackupLimits): Buffer {
  type Weigh = (entry: AdmZip.IZipEntry) => number;
  const parts = categories.map((id) => ({ id, def: CATEGORY_DEFS[id], entries: categoryEntries(zip, CATEGORY_DEFS[id]).map(({ entry }) => entry) }));
  const weights = (weigh: Weigh): number[] => parts.map(({ entries }) => entries.reduce((sum, entry) => sum + weigh(entry), 0));
  const heaviest = (weigh: Weigh): BackupCategoryId | undefined => {
    const weighed = weights(weigh);
    return parts[weighed.indexOf(Math.max(...weighed))]?.id;
  };

  const unpacked: Weigh = (entry) => entry.header.size;
  for (const { id, def, entries } of parts) {
    const most = perFileLimit(def, limits);
    if (entries.some((entry) => unpacked(entry) > most)) throw new BackupTooLargeError(`a file of more than ${most} bytes`, id);
  }
  if (weights(unpacked).reduce((sum, size) => sum + size, 0) > limits.totalBytes) {
    throw new BackupTooLargeError(`more than ${limits.totalBytes} bytes unpacked`, heaviest(unpacked));
  }
  const count = listingCounter(limits);
  for (const { entryName } of zip.getEntries()) {
    const over = count(entryName);
    if (over) throw new BackupTooLargeError(over, heaviest(() => 1));
  }
  const bytes = zip.toBuffer();
  if (bytes.length > limits.archiveBytes) throw new BackupTooLargeError(`${bytes.length} bytes`, heaviest((entry) => entry.header.compressedSize));
  return bytes;
}
