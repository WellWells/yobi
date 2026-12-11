import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { hasFatalIssue, isValidSkillName } from '../../shared/agentSkills';
import { readSkillFolder } from './skillFiles';
import type { ReadSkill, SkillFileScan } from './skillFiles';
import { bundledSkillsRoot } from './bundledSkillPaths';
import { sendLog } from '../helpers';

export interface BundledSkill {
  name: string;
  version: string;
  interfaceId: string;
  defaultEnabled: boolean;
  inFlows: boolean;
  locales: string[];
  hash: string;
  read: ReadSkill;
}

export async function skillHash(scan: SkillFileScan): Promise<string> {
  const hash = createHash('sha256');
  for (const file of [...scan.files].sort((a, b) => a.rel.localeCompare(b.rel))) {
    const data = await fs.readFile(file.abs);
    hash.update(JSON.stringify([file.rel, data.length]));
    hash.update(data);
  }
  return hash.digest('hex');
}

export function offeredIn(bundle: Pick<BundledSkill, 'locales'>, locale: string): boolean {
  return bundle.locales.length === 0 || bundle.locales.includes(locale);
}

interface HostMetadata {
  interface?: { id?: unknown };
  locales?: unknown;
  defaultEnabled?: unknown;
  flows?: unknown;
}

async function readBundle(dir: string, name: string): Promise<BundledSkill> {
  const read = await readSkillFolder(dir, name);
  if (!read || hasFatalIssue(read.view.issues) || !/^\d+\.\d+\.\d+$/.test(read.parsed.version ?? '')) {
    throw new Error('needs a valid document and semantic version');
  }
  const config = JSON.parse(await fs.readFile(path.join(dir, 'agents/yobi.json'), 'utf8')) as HostMetadata | null;
  const interfaceId = config?.interface?.id;
  if (typeof interfaceId !== 'string' || !/^[a-z][a-zA-Z0-9]*$/.test(interfaceId)) throw new Error('needs GUI metadata');
  if (config?.defaultEnabled !== undefined && typeof config.defaultEnabled !== 'boolean') throw new Error('has an unreadable enabled default');
  const locales = config?.locales ?? [];
  if (!Array.isArray(locales) || !locales.every((locale) => typeof locale === 'string' && locale)) {
    throw new Error('has an unreadable locale list');
  }
  return { name, version: read.parsed.version!, interfaceId, defaultEnabled: config?.defaultEnabled !== false, inFlows: config?.flows !== false, locales: locales as string[], hash: await skillHash(read.scan), read };
}

export async function bundledSkillCatalog(source = bundledSkillsRoot()): Promise<BundledSkill[]> {
  const folders = await fs.readdir(source, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') sendLog(`⚠️ [Skills] bundled skills folder unreadable: ${error.message}`);
    return [];
  });
  const catalog: BundledSkill[] = [];
  for (const folder of folders) {
    if (!folder.isDirectory() || !isValidSkillName(folder.name)) continue;
    try {
      catalog.push(await readBundle(path.join(source, folder.name), folder.name));
    } catch (error) {
      sendLog(`⚠️ [Skills] bundled skill "${folder.name}" skipped: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return catalog;
}
