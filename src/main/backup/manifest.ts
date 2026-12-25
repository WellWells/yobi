import { app } from 'electron';
import * as path from 'node:path';
import { getConfigPath } from '../config';
import { getFlowDataDir } from '../flow';
import { getOutputDir } from '../files';
import { USER_MEMORY_DIR, userMemoryDir, whileMemoryUnchanged } from '../memory/memoryStore';
import { HISTORY_DIR_NAME } from '../history/historyPaths';
import { skillsRoot } from '../agentSkills/skillPaths';
import { PEOPLE_DIR_NAME, peopleRoot } from '../people/peoplePaths';
import { BACKUP_CATEGORY_IDS } from '../../shared/types';
import type { BackupCategoryId } from '../../shared/types';
import { toIsoDate } from '../../shared/localTime';
import { isBackupConversationPath } from './fsUtils';
import { FLOW_FOLDERS_FILE } from '../../shared/flowFolders';

export const BACKUP_TYPE = 'yobi-backup';
export const BACKUP_VERSION = 1;
export const MANIFEST_ENTRY = 'manifest.json';

export interface BackupManifest {
  type: typeof BACKUP_TYPE;
  version: number;
  createdAt: string;
  appVersion: string;
  categories: BackupCategoryId[];
  counts: Partial<Record<BackupCategoryId, number>>;
}

export interface CategoryDef {
  id: BackupCategoryId;
  kind: 'file' | 'dir';
  zipPrefix: string;
  resolveSource: () => string | Promise<string>;
  fileFilter?: (relativePath: string) => boolean;
  replaceMode?: 'whole-dir' | 'by-filter';
  exclusively?: <T>(work: () => Promise<T>) => Promise<T>;
  companions?: () => string[];
  list?: boolean;
  leftOut?: readonly string[];
}

export const CATEGORY_DEFS: Record<BackupCategoryId, CategoryDef> = {
  config: {
    id: 'config',
    kind: 'file',
    zipPrefix: 'config.json',
    resolveSource: () => getConfigPath(),
    leftOut: ['yobiApi'],
  },
  flows: {
    id: 'flows',
    kind: 'file',
    zipPrefix: 'flows.json',
    resolveSource: () => path.join(getFlowDataDir(), 'flows.json'),
    companions: () => [path.join(getFlowDataDir(), FLOW_FOLDERS_FILE)],
    list: true,
  },
  checkpoints: {
    id: 'checkpoints',
    kind: 'dir',
    zipPrefix: 'flow-checkpoints',
    resolveSource: () => path.join(getFlowDataDir(), 'flow-checkpoints'),
    replaceMode: 'whole-dir',
  },
  memory: {
    id: 'memory',
    kind: 'dir',
    zipPrefix: 'flow-memory',
    resolveSource: () => path.join(app.getPath('userData'), 'flow-memory'),
    replaceMode: 'whole-dir',
  },
  userMemory: {
    id: 'userMemory',
    kind: 'dir',
    zipPrefix: USER_MEMORY_DIR,
    resolveSource: () => userMemoryDir(),
    replaceMode: 'whole-dir',
    exclusively: (work) => whileMemoryUnchanged(work),
  },
  skills: {
    id: 'skills',
    kind: 'dir',
    zipPrefix: 'skills',
    resolveSource: () => skillsRoot(),
    replaceMode: 'whole-dir',
  },
  outputs: {
    id: 'outputs',
    kind: 'dir',
    zipPrefix: 'outputs',
    resolveSource: () => getOutputDir(),
    fileFilter: isBackupConversationPath,
    replaceMode: 'by-filter',
  },
  people: {
    id: 'people',
    kind: 'dir',
    zipPrefix: PEOPLE_DIR_NAME,
    resolveSource: () => peopleRoot(),
    replaceMode: 'whole-dir',
  },
  history: {
    id: 'history',
    kind: 'dir',
    zipPrefix: HISTORY_DIR_NAME,
    resolveSource: () => path.join(getFlowDataDir(), HISTORY_DIR_NAME),
    replaceMode: 'whole-dir',
  },
};

export function orderCategories(ids: BackupCategoryId[]): BackupCategoryId[] {
  const wanted = new Set(ids);
  return BACKUP_CATEGORY_IDS.filter((id) => wanted.has(id));
}

export function isValidManifest(raw: unknown): raw is BackupManifest {
  if (!raw || typeof raw !== 'object') return false;
  const manifest = raw as Record<string, unknown>;
  if (manifest.type !== BACKUP_TYPE) return false;
  if (typeof manifest.version !== 'number') return false;
  if (manifest.version > BACKUP_VERSION) return false;
  if (typeof manifest.createdAt !== 'string' || typeof manifest.appVersion !== 'string') return false;
  if (!Array.isArray(manifest.categories)) return false;
  return true;
}

export function manifestCategories(manifest: BackupManifest): BackupCategoryId[] {
  const declared = manifest.categories.filter(
    (id): id is BackupCategoryId => (BACKUP_CATEGORY_IDS as readonly string[]).includes(id),
  );
  return orderCategories(declared);
}

export function buildBackupBaseName(prefix = 'backup-yobi'): string {
  return `${prefix}-${toIsoDate(new Date())}`;
}
