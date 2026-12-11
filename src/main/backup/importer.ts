import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import AdmZip from 'adm-zip';
import { sendLog } from '../helpers';
import { importConfigFromJson } from '../config';
import type { Config } from '../config';
import { loadFlowsFromDisk, migrateLoadedFlows, saveFlowsToDisk } from '../flow/flowPersistence';
import type {
  BackupCategoryId,
  BackupInspectItem,
  BackupInspectResult,
  BackupStrandedCategory,
  FlowDefinition,
} from '../../shared/types';
import { errorText } from '../../shared/errorText';
import {
  CATEGORY_DEFS,
  MANIFEST_ENTRY,
  isValidManifest,
  manifestCategories,
  orderCategories,
} from './manifest';
import type { BackupManifest, CategoryDef } from './manifest';
import { countCategoryItems } from './fsUtils';
import { RestoreStrandedError, readIncomingFiles, replaceDirFiles } from './restoreDir';
import { holdUnreviewedFlows } from './restoredFlows';
import { resetFlowVersionCache } from '../flow/flowVersions';
import { notionSyncRoot } from '../notion/notionSyncStore';
import { FOLDER_STATE_FILE } from '../conversationFolderPaths';
import { getFlowDataDir } from '../flow';
import { writeFileAtomic } from '../atomicWrite';
import { FLOW_FOLDERS_FILE, parseFlowFolders } from '../../shared/flowFolders';

interface ApplyBackupDeps {
  reloadFlows: () => Promise<void>;
}

interface ApplyBackupResult {
  restored: BackupCategoryId[];
  failed: BackupCategoryId[];
  stranded: BackupStrandedCategory[];
  importedConfig: Config | null;
  flowsPaused: number;
}

function countZipCategory(zip: AdmZip, def: CategoryDef): number {
  if (def.kind === 'file') return zip.getEntry(def.zipPrefix) ? 1 : 0;
  const prefix = `${def.zipPrefix}/`;
  let count = 0;
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const name = entry.entryName.replace(/\\/g, '/');
    if (!name.startsWith(prefix)) continue;
    if (def.fileFilter && !def.fileFilter(name.slice(prefix.length))) continue;
    count += 1;
  }
  return count;
}

function readManifest(zip: AdmZip): BackupManifest | 'no-manifest' | 'bad-manifest' {
  const manifestEntry = zip.getEntry(MANIFEST_ENTRY);
  if (!manifestEntry) return 'no-manifest';
  let manifest: unknown;
  try {
    manifest = JSON.parse(zip.readAsText(manifestEntry));
  } catch {
    return 'bad-manifest';
  }
  return isValidManifest(manifest) ? manifest : 'bad-manifest';
}

export async function inspectBackup(zipPath: string): Promise<BackupInspectResult> {
  let zip: AdmZip;
  try {
    zip = new AdmZip(zipPath);
  } catch {
    return { valid: false, error: 'not-zip', items: [] };
  }

  const manifest = readManifest(zip);
  if (typeof manifest === 'string') return { valid: false, error: manifest, items: [] };

  const items: BackupInspectItem[] = [];
  for (const id of manifestCategories(manifest)) {
    const def = CATEGORY_DEFS[id];
    const incomingCount = countZipCategory(zip, def);
    if (incomingCount === 0) continue;
    const currentCount = await countCategoryItems(def);
    items.push({ id, incomingCount, currentCount });
  }

  return {
    valid: true,
    appVersion: manifest.appVersion,
    createdAt: manifest.createdAt,
    items,
  };
}

async function restoreConfig(zip: AdmZip): Promise<Config | null> {
  const entry = zip.getEntry('config.json');
  if (!entry) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(zip.readAsText(entry));
  } catch {
    return null;
  }
  return await importConfigFromJson(parsed);
}

async function restoreFlows(zip: AdmZip, deps: ApplyBackupDeps): Promise<number | null> {
  const entry = zip.getEntry('flows.json');
  if (!entry) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(zip.readAsText(entry));
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const { flows, paused } = holdUnreviewedFlows(migrateLoadedFlows(parsed as FlowDefinition[]), await loadFlowsFromDisk());
  await saveFlowsToDisk(flows);
  await restoreFlowFolders(zip);
  await deps.reloadFlows();
  return paused;
}

async function restoreFlowFolders(zip: AdmZip): Promise<void> {
  const entry = zip.getEntry(FLOW_FOLDERS_FILE);
  if (!entry) return;
  let text: string;
  try {
    text = zip.readAsText(entry);
    if (!parseFlowFolders(JSON.parse(text))) throw new Error('not a flow folders file');
  } catch (err: unknown) {
    sendLog(`⚠️ Backup: kept the current flow folders, the backup's could not be read: ${errorText(err)}`);
    return;
  }
  await writeFileAtomic(path.join(getFlowDataDir(), FLOW_FOLDERS_FILE), text).catch((err: unknown) => {
    sendLog(`⚠️ Backup: could not restore the flow folders: ${errorText(err)}`);
  });
}

async function restoreDir(zip: AdmZip, def: CategoryDef): Promise<boolean> {
  const targetDir = await def.resolveSource();
  const incoming = readIncomingFiles(zip, def, targetDir);
  if (incoming.length === 0) return false;
  await replaceDirFiles(targetDir, def, incoming);
  return true;
}

export async function applyBackup(
  zipPath: string,
  requested: BackupCategoryId[],
  deps: ApplyBackupDeps,
): Promise<ApplyBackupResult> {
  const zip = new AdmZip(zipPath);
  const restored: BackupCategoryId[] = [];
  const failed: BackupCategoryId[] = [];
  const stranded: BackupStrandedCategory[] = [];
  let importedConfig: Config | null = null;
  let flowsPaused = 0;

  const manifest = readManifest(zip);
  if (typeof manifest === 'string') {
    sendLog(`⚠️ Backup restore refused: ${manifest}`);
    return { restored, failed, stranded, importedConfig, flowsPaused };
  }
  const declared = new Set(manifestCategories(manifest));

  for (const id of orderCategories(requested).filter((id) => declared.has(id))) {
    try {
      if (id === 'config') {
        const cfg = await restoreConfig(zip);
        if (cfg) {
          importedConfig = cfg;
          restored.push('config');
        }
      } else if (id === 'flows') {
        const paused = await restoreFlows(zip, deps);
        if (paused !== null) {
          flowsPaused = paused;
          restored.push('flows');
        }
      } else if (await restoreDir(zip, CATEGORY_DEFS[id])) {
        if (id === 'history') resetFlowVersionCache();
        if (id === 'outputs') await fs.rm(notionSyncRoot(), { recursive: true, force: true }).catch(() => undefined);
        if (id === 'outputs') await fs.rm(path.join(getFlowDataDir(), FOLDER_STATE_FILE), { force: true }).catch(() => undefined);
        restored.push(id);
      }
    } catch (err: unknown) {
      sendLog(`⚠️ Backup restore failed for "${id}": ${errorText(err)}`);
      failed.push(id);
      if (err instanceof RestoreStrandedError) stranded.push({ category: id, folder: err.holding });
    }
  }

  return { restored, failed, stranded, importedConfig, flowsPaused };
}
