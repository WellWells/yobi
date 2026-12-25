import * as path from 'node:path';
import * as fs from 'node:fs/promises';
import AdmZip from 'adm-zip';
import { sendLog } from '../helpers';
import { importConfigFromJson } from '../config';
import type { Config } from '../config';
import { loadFlowsFromDisk, migrateLoadedFlows } from '../flow/flowPersistence';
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
import { BACKUP_LIMITS, BackupTooLargeError, categoryEntries, checkUnpackedSize, openBackup, unpackedSize } from './backupArchive';
import { countCategoryItems, itemsInFile } from './fsUtils';
import { RestoreStrandedError, readIncomingFiles, replaceDirFiles } from './restoreDir';
import type { IncomingFile } from './restoreDir';
import { collectEncryptedSecrets, decryptTokenChecked } from '../configEncryption';
import { holdUnreviewedFlows } from './restoredFlows';
import { resetFlowVersionCache } from '../flow/flowVersions';
import { notionSyncRoot } from '../notion/notionSyncStore';
import { FOLDER_STATE_FILE } from '../conversationFolderPaths';
import { getFlowDataDir } from '../flow';
import { writeFileAtomic } from '../atomicWrite';
import { FLOW_FOLDERS_FILE, parseFlowFolders } from '../../shared/flowFolders';

export interface ApplyBackupDeps {
  replaceFlows: (flows: FlowDefinition[]) => Promise<void>;
  beforeReplace?: (categories: BackupCategoryId[]) => Promise<void>;
}

export interface ApplyBackupResult {
  restored: BackupCategoryId[];
  failed: BackupCategoryId[];
  stranded: BackupStrandedCategory[];
  importedConfig: Config | null;
  lostSecrets?: boolean;
  foldersNotWritten?: boolean;
  flowsPaused: number;
}

function zipHas(zip: AdmZip, def: CategoryDef): boolean {
  return def.kind === 'file' ? zip.getEntry(def.zipPrefix) !== null : categoryEntries(zip, def).length > 0;
}

async function countZipItems(zip: AdmZip, def: CategoryDef): Promise<number> {
  if (def.kind === 'dir') return categoryEntries(zip, def).length;
  const entry = zip.getEntry(def.zipPrefix);
  if (!entry) return 0;
  if (!def.list) return 1;
  try {
    await unpackedSize(entry, BACKUP_LIMITS.parsedFileBytes);
    return itemsInFile(def, zip.readAsText(entry));
  } catch {
    return 1;
  }
}

async function readManifest(zip: AdmZip): Promise<BackupManifest | 'no-manifest' | 'bad-manifest'> {
  const manifestEntry = zip.getEntry(MANIFEST_ENTRY);
  if (!manifestEntry) return 'no-manifest';
  let manifest: unknown;
  try {
    await unpackedSize(manifestEntry, BACKUP_LIMITS.parsedFileBytes);
    manifest = JSON.parse(zip.readAsText(manifestEntry));
  } catch {
    return 'bad-manifest';
  }
  return isValidManifest(manifest) ? manifest : 'bad-manifest';
}

export async function inspectBackup(zipPath: string): Promise<BackupInspectResult> {
  let zip: AdmZip;
  try {
    zip = await openBackup(zipPath);
  } catch (err: unknown) {
    return { valid: false, error: err instanceof BackupTooLargeError ? 'too-large' : 'not-zip', items: [] };
  }

  const manifest = await readManifest(zip);
  if (typeof manifest === 'string') return { valid: false, error: manifest, items: [] };

  const items: BackupInspectItem[] = [];
  for (const id of manifestCategories(manifest)) {
    const def = CATEGORY_DEFS[id];
    const incomingCount = await countZipItems(zip, def);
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

async function restoreConfig(zip: AdmZip): Promise<{ config: Config; lostSecrets: boolean } | null> {
  const entry = zip.getEntry('config.json');
  if (!entry) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(zip.readAsText(entry));
  } catch {
    return null;
  }
  const restored = await importConfigFromJson(parsed);
  if (!restored) return null;
  const lostSecrets = [...collectEncryptedSecrets(parsed)].some((stored) => decryptTokenChecked(stored, 'a restored key').failed);
  return { config: restored, lostSecrets };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isFlowShaped(entry: unknown): boolean {
  if (!isRecord(entry)) return false;
  const isTrigger = (value: unknown): boolean => isRecord(value) && typeof value.type === 'string';
  const extra = entry.extraTriggers;
  if (typeof entry.id !== 'string' || !entry.id || typeof entry.name !== 'string') return false;
  if (!isTrigger(entry.trigger)) return false;
  if (extra !== undefined && extra !== null && !(Array.isArray(extra) && extra.every(isTrigger))) return false;
  return Array.isArray(entry.steps)
    && entry.steps.every((step) => isRecord(step) && typeof step.id === 'string' && typeof step.type === 'string' && isRecord(step.config));
}

async function restoreFlows(zip: AdmZip, deps: ApplyBackupDeps, own: boolean): Promise<{ paused: number; foldersWritten: boolean } | null> {
  const entry = zip.getEntry('flows.json');
  if (!entry) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(zip.readAsText(entry));
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  if (!parsed.every(isFlowShaped)) return null;
  const incoming = migrateLoadedFlows(parsed as FlowDefinition[]);
  const { flows, paused } = own ? { flows: incoming, paused: 0 } : holdUnreviewedFlows(incoming, await loadFlowsFromDisk());
  await deps.replaceFlows(flows);
  return { paused, foldersWritten: await restoreFlowFolders(zip, own) };
}

async function restoreFlowFolders(zip: AdmZip, own: boolean): Promise<boolean> {
  const entry = zip.getEntry(FLOW_FOLDERS_FILE);
  if (!entry) {
    if (!own) return true;
    return fs.rm(path.join(getFlowDataDir(), FLOW_FOLDERS_FILE), { force: true }).then(() => true, () => false);
  }
  let text: string;
  try {
    text = zip.readAsText(entry);
    if (!parseFlowFolders(JSON.parse(text))) throw new Error('not a flow folders file');
  } catch (err: unknown) {
    sendLog(`⚠️ Backup: kept the current flow folders, the backup's could not be read: ${errorText(err)}`);
    return false;
  }
  try {
    await writeFileAtomic(path.join(getFlowDataDir(), FLOW_FOLDERS_FILE), text);
    return true;
  } catch (err: unknown) {
    sendLog(`⚠️ Backup: could not restore the flow folders: ${errorText(err)}`);
    return false;
  }
}

function replaceFiles(targetDir: string, def: CategoryDef, incoming: IncomingFile[]): Promise<void> {
  const replace = (): Promise<void> => replaceDirFiles(targetDir, def, incoming);
  return def.exclusively ? def.exclusively(replace) : replace();
}

async function restoreDir(zip: AdmZip, def: CategoryDef): Promise<boolean> {
  const targetDir = await def.resolveSource();
  const incoming = readIncomingFiles(zip, def, targetDir);
  if (incoming.length === 0) return false;
  await replaceFiles(targetDir, def, incoming);
  return true;
}

async function afterDirReplaced(id: BackupCategoryId): Promise<void> {
  if (id === 'history') resetFlowVersionCache();
  if (id !== 'outputs') return;
  await fs.rm(notionSyncRoot(), { recursive: true, force: true }).catch(() => undefined);
  await fs.rm(path.join(getFlowDataDir(), FOLDER_STATE_FILE), { force: true }).catch(() => undefined);
}

function noteFailure(id: BackupCategoryId, err: unknown, result: ApplyBackupResult): void {
  sendLog(`⚠️ Backup restore failed for "${id}": ${errorText(err)}`);
  result.failed.push(id);
  if (err instanceof RestoreStrandedError) result.stranded.push({ category: id, folder: err.holding });
}

async function applyZip(
  zip: AdmZip,
  requested: BackupCategoryId[],
  deps: ApplyBackupDeps,
  own: boolean,
): Promise<ApplyBackupResult> {
  const result: ApplyBackupResult = { restored: [], failed: [], stranded: [], importedConfig: null, flowsPaused: 0 };

  const manifest = await readManifest(zip);
  if (typeof manifest === 'string') {
    sendLog(`⚠️ Backup restore refused: ${manifest}`);
    return result;
  }
  const declared = new Set(manifestCategories(manifest));
  const wanted = orderCategories(requested).filter((id) => declared.has(id));
  const present = wanted.filter((id) => zipHas(zip, CATEGORY_DEFS[id]));
  if (!own) await checkUnpackedSize(zip, present);
  await deps.beforeReplace?.(present);

  for (const id of wanted) {
    try {
      if (id === 'config') {
        const restored = await restoreConfig(zip);
        if (restored) {
          result.importedConfig = restored.config;
          if (restored.lostSecrets) result.lostSecrets = true;
          result.restored.push('config');
        }
      } else if (id === 'flows') {
        const flows = await restoreFlows(zip, deps, own);
        if (flows) {
          result.flowsPaused = flows.paused;
          if (!flows.foldersWritten) result.foldersNotWritten = true;
          result.restored.push('flows');
        }
      } else if (await restoreDir(zip, CATEGORY_DEFS[id])) {
        await afterDirReplaced(id);
        result.restored.push(id);
      }
    } catch (err: unknown) {
      noteFailure(id, err, result);
    }
  }

  for (const id of own ? wanted : present) {
    if (!result.restored.includes(id) && !result.failed.includes(id)) noteFailure(id, new Error('nothing of it could be used'), result);
  }

  return result;
}

export async function applyBackup(
  zipPath: string,
  requested: BackupCategoryId[],
  deps: ApplyBackupDeps,
): Promise<ApplyBackupResult> {
  return applyZip(await openBackup(zipPath), requested, deps, false);
}

async function emptyCategory(id: BackupCategoryId, deps: ApplyBackupDeps): Promise<boolean> {
  if (id === 'config') return true;
  if (id === 'flows') {
    await deps.replaceFlows([]);
    try {
      await fs.rm(path.join(getFlowDataDir(), FLOW_FOLDERS_FILE), { force: true });
      return true;
    } catch (err: unknown) {
      sendLog(`⚠️ Backup: could not remove the flow folders: ${errorText(err)}`);
      return false;
    }
  }
  const def = CATEGORY_DEFS[id];
  await replaceFiles(await def.resolveSource(), def, []);
  await afterDirReplaced(id);
  return true;
}

export async function applyRestorePoint(
  point: { zipPath: string; saved: BackupCategoryId[]; empty: BackupCategoryId[] },
  deps: ApplyBackupDeps,
): Promise<ApplyBackupResult> {
  const zip = new AdmZip(point.zipPath);
  const manifest = await readManifest(zip);
  const declared = typeof manifest === 'string' ? [] : manifestCategories(manifest);
  if (!point.saved.every((id) => declared.includes(id))) throw new Error('the saved copy no longer holds what it kept');
  const result = await applyZip(zip, point.saved, deps, true);
  const toEmpty = orderCategories(point.empty).filter((category) => category !== 'config');
  if (result.failed.length > 0) {
    result.failed = orderCategories([...result.failed, ...toEmpty]);
    return result;
  }
  for (const id of toEmpty) {
    try {
      if (!await emptyCategory(id, deps)) result.foldersNotWritten = true;
      result.restored.push(id);
    } catch (err: unknown) {
      noteFailure(id, err, result);
    }
  }
  result.restored = orderCategories(result.restored);
  return result;
}
