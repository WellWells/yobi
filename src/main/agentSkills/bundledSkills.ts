import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { sendLog } from '../helpers';
import { bundledSkillCatalog, offeredIn, skillHash } from './bundledSkillCatalog';
import type { BundledSkill } from './bundledSkillCatalog';
import { bundledSkillNumber } from './bundledSkillNumber';
import { bundledLane, readBundledState, writeBundledState } from './bundledSkillState';
import type { BundledRecord, BundledState } from './bundledSkillState';
import { replaceBundledSkill, sweepBundledTemp } from './bundledSkillVersions';
import { readSkillFolder } from './skillFiles';
import type { BundledSkillView } from '../../shared/agentSkills';
import { skillsRoot } from './skillPaths';

export { bundledSkillsRoot } from './bundledSkillPaths';

let readLocale: () => string = () => '';

export function setSkillLocale(read: () => string): void {
  readLocale = read;
}

export async function isBundledSkill(name: string): Promise<boolean> {
  return (await bundledSkillCatalog()).some((entry) => entry.name === name);
}

export async function hiddenBundledSkills(): Promise<Set<string>> {
  const locale = readLocale();
  const catalog = await bundledSkillCatalog();
  const hidden = new Set(catalog.filter((entry) => !offeredIn(entry, locale)).map((entry) => entry.name));
  const retired = 'folder-organize';
  if (!catalog.some((entry) => entry.name === retired)) {
    const root = skillsRoot();
    const record = await readBundledState(root).then((state) => state[retired], () => undefined);
    if (record?.hash && !record.held) {
      const read = await readSkillFolder(path.join(root, retired), retired).catch(() => null);
      if (read && await skillHash(read.scan).catch(() => '') === record.hash) hidden.add(retired);
    }
  }
  return hidden;
}

export async function defaultDisabledBundledSkills(): Promise<Set<string>> {
  return new Set((await bundledSkillCatalog()).filter((entry) => !entry.defaultEnabled).map((entry) => entry.name));
}

export async function bundledSkillsOutsideFlows(): Promise<Set<string>> {
  return new Set((await bundledSkillCatalog()).filter((entry) => !entry.inFlows).map((entry) => entry.name));
}

let swept = '';

async function followsShipped(root: string, bundle: BundledSkill, record: BundledRecord): Promise<boolean> {
  if (!record.hash || record.held || !await hasUpdate(bundle, record)) return false;
  const read = await readSkillFolder(path.join(root, bundle.name), bundle.name).catch(() => null);
  return read !== null && await skillHash(read.scan) === record.hash;
}

export function ensureBundledSkills(source?: string): Promise<void> {
  const root = skillsRoot();
  return bundledLane(async () => {
    if (swept !== root) {
      swept = root;
      await sweepBundledTemp(root);
    }
    const locale = readLocale();
    const catalog = (await bundledSkillCatalog(source)).filter((entry) => offeredIn(entry, locale));
    if (catalog.length === 0) return;
    const state = await readBundledState(root);
    for (const bundle of catalog) {
      const record = state[bundle.name];
      if (record) {
        try {
          if (await followsShipped(root, bundle, record)) {
            await replaceBundledSkill(root, bundle.name, bundle.read.scan, state, bundle.version, bundle.hash);
            sendLog(`🧩 [Skills] built-in skill "${bundle.name}" updated to the shipped copy (${bundle.version})`);
          }
        } catch (error) {
          sendLog(`⚠️ [Skills] built-in skill "${bundle.name}" not updated: ${error instanceof Error ? error.message : String(error)}`);
        }
        continue;
      }
      const existing = await fs.lstat(path.join(root, bundle.name)).then(() => true, (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return false;
        throw error;
      });
      if (existing) {
        state[bundle.name] = { version: '', hash: '', revisions: [] };
        await writeBundledState(root, state);
        continue;
      }
      await replaceBundledSkill(root, bundle.name, bundle.read.scan, state, bundle.version, bundle.hash);
    }
  }).catch((error) => {
    sendLog(`⚠️ [Skills] bundled skills unavailable: ${error instanceof Error ? error.message : String(error)}`);
  });
}

export interface BundledSkillStatus {
  bundle: BundledSkill;
  view: BundledSkillView;
}

async function hasUpdate(bundle: BundledSkill, record?: BundledRecord): Promise<boolean> {
  if (!record?.version) return true;
  const current = bundledSkillNumber(bundle.name, record.version);
  if (current === undefined) return false;
  const available = Number(bundle.version);
  if (current !== available) return current < available;
  if (record.hash === bundle.hash) return false;
  if (record.version === bundle.version) return true;
  return record.hash !== await skillHash(bundle.read.scan, record.version);
}

async function bundledStatus(root: string, bundle: BundledSkill, state: BundledState): Promise<BundledSkillStatus> {
  const record = state[bundle.name];
  const read = await readSkillFolder(path.join(root, bundle.name), bundle.name).catch(() => null);
  return {
    bundle,
    view: {
      interfaceId: bundle.interfaceId,
      installed: read !== null,
      currentVersion: String(bundledSkillNumber(bundle.name, record?.version ?? read?.parsed.version ?? '') ?? ''),
      availableVersion: bundle.version,
      inFlows: bundle.inFlows,
      updateAvailable: read !== null && await hasUpdate(bundle, record),
      modified: read !== null && (!record?.hash || await skillHash(read.scan) !== record.hash),
      revisions: record?.revisions.map(({ id, version, createdAt }) => ({
        id, version: String(bundledSkillNumber(bundle.name, version) ?? ''), createdAt,
      })) ?? [],
    },
  };
}

export async function bundledSkillStatuses(): Promise<BundledSkillStatus[]> {
  const root = skillsRoot();
  const locale = readLocale();
  const catalog = (await bundledSkillCatalog()).filter((entry) => offeredIn(entry, locale));
  const state = await readBundledState(root).catch((): BundledState => ({}));
  const statuses: BundledSkillStatus[] = [];
  for (const bundle of catalog) {
    try {
      statuses.push(await bundledStatus(root, bundle, state));
    } catch (error) {
      sendLog(`⚠️ [Skills] bundled skill "${bundle.name}" status unreadable: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return statuses;
}
