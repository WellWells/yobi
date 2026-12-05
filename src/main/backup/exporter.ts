import { existsSync } from 'node:fs';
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
import { countCategoryItems, walkDirFiles } from './fsUtils';

export class BackupUnreadableError extends Error {
  constructor(readonly files: string[]) {
    super(`Could not read ${files.join(', ')}`);
    this.name = 'BackupUnreadableError';
  }
}

function addFileOrRecord(zip: AdmZip, abs: string, zipDir: string, shownAs: string, unreadable: string[]): boolean {
  try {
    zip.addLocalFile(abs, zipDir);
    return true;
  } catch {
    if (existsSync(abs)) unreadable.push(shownAs);
    return false;
  }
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
): Promise<BackupCategoryId[]> {
  const zip = new AdmZip();
  const included: BackupCategoryId[] = [];
  const counts: Partial<Record<BackupCategoryId, number>> = {};
  const unreadable: string[] = [];

  for (const id of orderCategories(requested)) {
    const def = CATEGORY_DEFS[id];
    const source = await def.resolveSource();

    if (def.kind === 'file') {
      if (!existsSync(source)) continue;
      if (!addFileOrRecord(zip, source, '', def.zipPrefix, unreadable)) continue;
      for (const companion of def.companions?.() ?? []) {
        if (!existsSync(companion)) continue;
        addFileOrRecord(zip, companion, '', path.basename(companion), unreadable);
      }
      included.push(id);
      counts[id] = 1;
      continue;
    }

    const files = walkDirFiles(source, def.fileFilter);
    if (files.length === 0) continue;
    let added = 0;
    for (const file of files) {
      const zipRel = `${def.zipPrefix}/${file.rel}`;
      const slash = zipRel.lastIndexOf('/');
      if (addFileOrRecord(zip, file.abs, slash >= 0 ? zipRel.slice(0, slash) : '', file.rel, unreadable)) added += 1;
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

  zip.writeZip(targetPath);
  return included;
}
