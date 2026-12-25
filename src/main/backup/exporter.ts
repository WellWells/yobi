import * as path from 'node:path';
import { getAppVersion } from '../appVersion';
import AdmZip from 'adm-zip';
import { BACKUP_CATEGORY_IDS } from '../../shared/types';
import type { BackupCategoryId, BackupCategoryInfo } from '../../shared/types';
import {
  BACKUP_TYPE,
  BACKUP_VERSION,
  CATEGORY_DEFS,
  MANIFEST_ENTRY,
  orderCategories,
} from './manifest';
import type { BackupManifest } from './manifest';
import { BACKUP_LIMITS, packRestorable } from './backupArchive';
import type { BackupLimits } from './backupArchive';
import { writeFileAtomic } from '../atomicWrite';
import { countCategoryItems, isThere, itemsInFile, walkDirFiles } from './fsUtils';
import type { WalkedFile } from './fsUtils';

export class BackupUnreadableError extends Error {
  constructor(readonly files: string[]) {
    super(`Could not read ${files.join(', ')}`);
    this.name = 'BackupUnreadableError';
  }
}

async function addFileOrRecord(zip: AdmZip, abs: string, zipDir: string, shownAs: string, unreadable: string[]): Promise<boolean> {
  try {
    zip.addLocalFile(abs, zipDir);
    return true;
  } catch {
    if (await isThere(abs).catch(() => true)) unreadable.push(shownAs);
    return false;
  }
}

function leaveOut(zip: AdmZip, entryName: string, fields: readonly string[]): void {
  const entry = zip.getEntry(entryName);
  if (!entry) return;
  let parsed: unknown;
  try {
    parsed = JSON.parse(entry.getData().toString('utf-8'));
  } catch {
    return;
  }
  if (!parsed || typeof parsed !== 'object' || !fields.some((field) => field in parsed)) return;
  const rest = Object.fromEntries(Object.entries(parsed).filter(([field]) => !fields.includes(field)));
  zip.updateFile(entry, Buffer.from(JSON.stringify(rest, null, 2), 'utf-8'));
}

export async function getCategoryInfos(): Promise<BackupCategoryInfo[]> {
  return Promise.all(
    BACKUP_CATEGORY_IDS.map(async (id) => {
      const count = await countCategoryItems(CATEGORY_DEFS[id]);
      return { id, count, available: count > 0 };
    }),
  );
}

export async function buildBackupZip(
  requested: BackupCategoryId[],
  targetPath: string,
  limits: BackupLimits | null = BACKUP_LIMITS,
  packed?: (id: BackupCategoryId, text: string) => void,
): Promise<BackupCategoryId[]> {
  const zip = new AdmZip();
  const included: BackupCategoryId[] = [];
  const counts: Partial<Record<BackupCategoryId, number>> = {};
  const unreadable: string[] = [];

  for (const id of orderCategories(requested)) {
    const def = CATEGORY_DEFS[id];
    const source = await def.resolveSource();

    if (def.kind === 'file') {
      const there = await isThere(source).catch(() => null);
      if (there === null) unreadable.push(def.zipPrefix);
      if (!there || !(await addFileOrRecord(zip, source, '', def.zipPrefix, unreadable))) continue;
      if (def.leftOut) leaveOut(zip, def.zipPrefix, def.leftOut);
      for (const companion of def.companions?.() ?? []) {
        if (await isThere(companion).catch(() => true)) await addFileOrRecord(zip, companion, '', path.basename(companion), unreadable);
      }
      included.push(id);
      const text = zip.readAsText(def.zipPrefix);
      counts[id] = itemsInFile(def, text);
      packed?.(id, text);
      continue;
    }

    let files: WalkedFile[];
    try {
      files = walkDirFiles(source, def.fileFilter);
    } catch (err: unknown) {
      const at = (err as NodeJS.ErrnoException).path;
      unreadable.push((at && path.relative(source, at).replace(/\\/g, '/')) || def.zipPrefix);
      continue;
    }
    if (files.length === 0) continue;
    let added = 0;
    for (const file of files) {
      const zipRel = `${def.zipPrefix}/${file.rel}`;
      const slash = zipRel.lastIndexOf('/');
      if (await addFileOrRecord(zip, file.abs, slash >= 0 ? zipRel.slice(0, slash) : '', file.rel, unreadable)) added += 1;
    }
    if (added === 0) continue;
    included.push(id);
    counts[id] = added;
  }

  if (unreadable.length > 0) throw new BackupUnreadableError(unreadable);

  const manifest: BackupManifest = {
    type: BACKUP_TYPE,
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    appVersion: getAppVersion(),
    categories: included,
    counts,
  };
  zip.addFile(MANIFEST_ENTRY, Buffer.from(JSON.stringify(manifest, null, 2), 'utf-8'));

  await writeFileAtomic(targetPath, limits ? packRestorable(zip, included, limits) : zip.toBuffer());
  return included;
}
