import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import { writeFileAtomic } from '../atomicWrite';
import { sendLog } from '../helpers';
import {
  SKILL_FILE, hasFatalIssue, isValidSkillName, parseSkillMarkdown, skillTriggerText, withSkillIdentity,
} from '../../shared/agentSkills';
import { skillOriginUrl } from '../../shared/agentSkills';
import { IMAGE_OPTIMIZATION_SKILL } from '../../shared/imageTools';
import type { AgentSkillView, SkillOrigin, SkillSaveResult } from '../../shared/agentSkills';
import { SKILL_STATE_FILE, skillsRoot } from './skillPaths';
import { copySkillFiles, findSkillFile, moveSkillFolder, readSkillFolder } from './skillFiles';
import type { SkillFileScan } from './skillFiles';
import { skillTokenCost } from './skillTokens';
import {
  bundledSkillStatuses, bundledSkillsOutsideFlows, defaultDisabledBundledSkills, ensureBundledSkills, hiddenBundledSkills, isBundledSkill,
} from './bundledSkills';

export interface SkillState {
  enabled: boolean;
  source?: string;
  installedAt?: string;
  origin?: SkillOrigin;
  tree?: string;
  latest?: string;
}

export type StateFile = Record<string, SkillState>;

let stateQueue: Promise<unknown> = Promise.resolve();

interface ImageSkillControl {
  read: () => boolean;
  write: (enabled: boolean) => Promise<void>;
}

let imageControl: ImageSkillControl | null = null;

export function setImageSkillControl(control: ImageSkillControl | null): void {
  imageControl = control;
}

function readOrigin(raw: unknown): SkillOrigin | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const fields = [value.owner, value.repo, value.ref, value.path];
  if (!fields.every((field) => typeof field === 'string')) return null;
  const [owner, repo, ref, at] = fields as string[];
  return owner && repo && ref ? { owner, repo, ref, path: at } : null;
}

export async function readState(): Promise<StateFile> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(path.join(skillsRoot(), SKILL_STATE_FILE), 'utf8'));
    const skills = (parsed as { skills?: unknown } | null)?.skills;
    if (!skills || typeof skills !== 'object' || Array.isArray(skills)) return {};
    const out: StateFile = {};
    for (const [name, value] of Object.entries(skills as Record<string, unknown>)) {
      const entry = value as Partial<SkillState> | null;
      if (!isValidSkillName(name) || !entry || typeof entry !== 'object') continue;
      const origin = readOrigin(entry.origin);
      out[name] = {
        enabled: entry.enabled !== false,
        ...(typeof entry.source === 'string' ? { source: entry.source } : {}),
        ...(typeof entry.installedAt === 'string' ? { installedAt: entry.installedAt } : {}),
        ...(origin ? { origin } : {}),
        ...(origin && typeof entry.tree === 'string' ? { tree: entry.tree } : {}),
        ...(origin && typeof entry.latest === 'string' ? { latest: entry.latest } : {}),
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function updateState(change: (state: StateFile) => void): Promise<void> {
  const next = stateQueue.then(async () => {
    const state = await readState();
    change(state);
    await fs.mkdir(skillsRoot(), { recursive: true });
    await writeFileAtomic(path.join(skillsRoot(), SKILL_STATE_FILE), `${JSON.stringify({ version: 1, skills: state }, null, 2)}\n`);
  });
  stateQueue = next.catch(() => undefined);
  return next;
}

export async function installedSkillDir(name: string): Promise<string | null> {
  if (!isValidSkillName(name)) return null;
  const dir = path.join(skillsRoot(), name);
  return (await findSkillFile(dir)) ? dir : null;
}

async function skillFolders(): Promise<string[]> {
  const entries = await fs.readdir(skillsRoot(), { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isDirectory() && isValidSkillName(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

export async function listSkills(): Promise<AgentSkillView[]> {
  await ensureBundledSkills();
  const state = await readState();
  const views: AgentSkillView[] = [];
  const bundles = await bundledSkillStatuses();
  const hidden = await hiddenBundledSkills();
  for (const folder of await skillFolders()) {
    if (hidden.has(folder)) continue;
    const read = await readSkillFolder(path.join(skillsRoot(), folder), folder).catch(() => null);
    if (!read) continue;
    const entry = state[folder];
    const bundle = bundles.find(({ bundle }) => bundle.name === folder);
    views.push({
      ...read.view,
      name: folder,
      enabled: folder === IMAGE_OPTIMIZATION_SKILL && bundle && imageControl
        ? imageControl.read() : entry?.enabled ?? bundle?.bundle.defaultEnabled ?? true,
      source: entry?.source ?? '',
      installedAt: entry?.installedAt ?? '',
      ...(entry?.origin && entry.tree && entry.latest && entry.tree !== entry.latest ? { update: skillOriginUrl(entry.origin) } : {}),
      ...(bundle ? { bundled: bundle.view, version: bundle.view.currentVersion } : {}),
      tokens: skillTokenCost(folder, read),
    });
  }
  for (const { bundle, view } of bundles) {
    if (views.some((entry) => entry.name === bundle.name)) continue;
    views.push({ ...bundle.read.view, name: bundle.name, enabled: false, source: '', installedAt: '', bundled: view });
  }
  return views;
}

export interface AgentSkillEntry {
  name: string;
  trigger: string;
  modelInvocable: boolean;
}

export async function listAgentSkills(): Promise<AgentSkillEntry[]> {
  return (await readSkillEntries()).filter(({ enabled }) => enabled).map(({ enabled: _enabled, ...entry }) => entry);
}

export async function listFlowSkills(): Promise<(AgentSkillEntry & { enabled: boolean })[]> {
  const outside = await bundledSkillsOutsideFlows();
  return (await readSkillEntries()).filter((entry) => !outside.has(entry.name));
}

async function readSkillEntries(): Promise<(AgentSkillEntry & { enabled: boolean })[]> {
  await ensureBundledSkills();
  const state = await readState();
  const entries: (AgentSkillEntry & { enabled: boolean })[] = [];
  const hidden = await hiddenBundledSkills();
  const defaultDisabled = await defaultDisabledBundledSkills();
  for (const folder of await skillFolders()) {
    if (hidden.has(folder) || folder === IMAGE_OPTIMIZATION_SKILL) continue;
    const enabled = state[folder]?.enabled ?? !defaultDisabled.has(folder);
    const file = await findSkillFile(path.join(skillsRoot(), folder));
    if (!file) continue;
    try {
      const parsed = parseSkillMarkdown(await fs.readFile(file, 'utf8'), folder);
      if (hasFatalIssue(parsed.issues)) continue;
      entries.push({ name: folder, trigger: skillTriggerText(parsed), modelInvocable: parsed.modelInvocable, enabled });
    } catch {
    }
  }
  return entries;
}

export async function setSkillEnabled(name: string, enabled: boolean): Promise<boolean> {
  if (!(await installedSkillDir(name))) return false;
  if (name === IMAGE_OPTIMIZATION_SKILL && imageControl && await isBundledSkill(name)) {
    await imageControl.write(enabled);
    return true;
  }
  await updateState((state) => {
    state[name] = { ...(state[name] ?? {}), enabled };
  });
  return true;
}

function asideName(name: string): string {
  return path.join(skillsRoot(), `.${name}.${randomBytes(6).toString('hex')}`);
}

export async function saveSkillDoc(name: string, text: string): Promise<SkillSaveResult> {
  const dir = await installedSkillDir(name);
  if (!dir) return { ok: false, issue: { code: 'notFound', detail: name } };
  const parsed = parseSkillMarkdown(text, '');
  const fatal = parsed.issues.find((issue) => hasFatalIssue([issue]));
  if (fatal) return { ok: false, issue: fatal };
  const target = parsed.name;
  if (target !== name && await isBundledSkill(name)) return { ok: false, issue: { code: 'bundledRename', detail: name } };
  if (target !== name && await isBundledSkill(target)) return { ok: false, issue: { code: 'bundledName', detail: target } };
  if (target !== name && (await installedSkillDir(target) || await fs.stat(path.join(skillsRoot(), target)).then(() => true, () => false))) {
    return { ok: false, issue: { code: 'nameTaken', detail: target } };
  }
  const file = await findSkillFile(dir);
  const next = withSkillIdentity(text, target, null);
  const before = file ? await fs.readFile(file, 'utf8').catch(() => '') : '';
  if (target === name && before === next) return { ok: true, name };
  if (file && path.basename(file) !== SKILL_FILE) await fs.rename(file, path.join(dir, SKILL_FILE));
  await writeFileAtomic(path.join(dir, SKILL_FILE), next);
  if (target !== name) await moveSkillFolder(dir, path.join(skillsRoot(), target));
  const enabled = !(await defaultDisabledBundledSkills()).has(name);
  await updateState((state) => {
    const { origin: _origin, tree: _tree, latest: _latest, ...kept } = state[name] ?? { enabled };
    delete state[name];
    state[target] = kept;
  });
  if (target !== name) sendLog(`🧩 [Skills] renamed "${name}" → "${target}"`);
  return { ok: true, name: target };
}

export async function markSkillEdited(name: string): Promise<void> {
  const enabled = !(await defaultDisabledBundledSkills()).has(name);
  return updateState((state) => {
    const { origin: _origin, tree: _tree, latest: _latest, ...kept } = state[name] ?? { enabled };
    state[name] = kept;
  });
}

export async function deleteSkill(name: string): Promise<boolean> {
  if (await isBundledSkill(name)) return false;
  const dir = await installedSkillDir(name);
  if (!dir) return false;
  const aside = asideName(name);
  await moveSkillFolder(dir, aside);
  await fs.rm(aside, { recursive: true, force: true });
  await updateState((state) => {
    delete state[name];
  });
  sendLog(`🧩 [Skills] deleted "${name}"`);
  return true;
}

export async function installSkillFiles(
  scan: SkillFileScan,
  name: string,
  options: { source: string; description: string | null; skillFile: string; origin?: SkillOrigin },
): Promise<void> {
  if (await isBundledSkill(name)) throw new Error(`"${name}" is a built-in skill`);
  const root = skillsRoot();
  await fs.mkdir(root, { recursive: true });
  const incoming = asideName(`install-${name}`);
  try {
    await copySkillFiles(scan, incoming);
    const copied = path.join(incoming, ...options.skillFile.split('/'));
    const text = await fs.readFile(copied, 'utf8');
    if (options.skillFile !== SKILL_FILE) await fs.rm(copied, { force: true });
    await writeFileAtomic(path.join(incoming, SKILL_FILE), withSkillIdentity(text, name, options.description));
    const dest = path.join(root, name);
    const old = await fs.stat(dest).then(() => asideName(`old-${name}`), () => null);
    if (old) await moveSkillFolder(dest, old);
    try {
      await moveSkillFolder(incoming, dest);
    } catch (err) {
      if (old) await moveSkillFolder(old, dest).catch(() => undefined);
      throw err;
    }
    if (old) await fs.rm(old, { recursive: true, force: true }).catch(() => undefined);
  } catch (err) {
    await fs.rm(incoming, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }
  await updateState((state) => {
    state[name] = {
      enabled: state[name]?.enabled !== false,
      source: options.source,
      installedAt: new Date().toISOString(),
      ...(options.origin ? { origin: options.origin } : {}),
    };
  });
  sendLog(`🧩 [Skills] installed "${name}" (${scan.files.length} files) from ${options.source || 'a local folder'}`);
}
