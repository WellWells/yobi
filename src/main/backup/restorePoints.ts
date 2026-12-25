import * as fs from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import AdmZip from 'adm-zip';
import type { BackupCategoryId, RestorePointInfo } from '../../shared/types';
import { errorText } from '../../shared/errorText';
import { RESTORE_POINT_CAP, RESTORE_POINT_DAYS } from '../../shared/restorePoints';
import { sendLog } from '../helpers';
import { buildBackupZip } from './exporter';
import { CATEGORY_DEFS, MANIFEST_ENTRY, isValidManifest, orderCategories } from './manifest';
import { restorePointsDir } from './restorePointPaths';
import {
  DAY_MS,
  ID_RE,
  drop,
  exclusively,
  expiresAt,
  folderMayBeThere,
  givesBack,
  indexToAddTo,
  newestFirst,
  partPathOf,
  readIndex,
  removeFile,
  targetsOf,
  unlistedFiles,
  usable,
  writeIndex,
  zipPathOf,
} from './restorePointIndex';
import type { StoredPoint } from './restorePointIndex';
import type { FlowDefinition } from '../../shared/types';
import type { KeptFlowIds } from '../flow/types';

export interface RestorePointContent {
  id: string;
  zipPath: string;
  saved: BackupCategoryId[];
  empty: BackupCategoryId[];
}

function flowIdsIn(text: string): KeptFlowIds | undefined {
  try {
    const flows = JSON.parse(text) as FlowDefinition[];
    return { flowIds: flows.map((flow) => flow.id), stepIds: flows.flatMap((flow) => flow.steps.map((step) => step.id)) };
  } catch {
    return undefined;
  }
}

export async function keptRestoreFlows(now = Date.now()): Promise<KeptFlowIds | null> {
  const kept: KeptFlowIds = { flowIds: [], stepIds: [] };
  try {
    for (const point of await exclusively(readIndex)) {
      if (!point.saved.includes('flows') || !givesBack(point) || !(await usable(point, now))) continue;
      if (!point.flows) return null;
      kept.flowIds.push(...point.flows.flowIds);
      kept.stepIds.push(...point.flows.stepIds);
    }
    return kept;
  } catch (err: unknown) {
    sendLog(`⚠️ ${errorText(err)}`);
    return null;
  }
}

export async function createRestorePoint(categories: readonly BackupCategoryId[], now = new Date()): Promise<string | null> {
  const wanted = orderCategories([...categories]);
  if (wanted.length === 0) return null;
  const id = `rp-${now.getTime().toString(36)}-${randomBytes(4).toString('hex')}`;
  await fs.mkdir(restorePointsDir(), { recursive: true });
  const part = partPathOf(id);
  let saved: BackupCategoryId[];
  let flows: KeptFlowIds | undefined;
  try {
    saved = await buildBackupZip(wanted, part, null, (category, text) => { if (category === 'flows') flows = flowIdsIn(text); });
    if (saved.length > 0) await fs.rename(part, zipPathOf(id));
  } finally {
    await fs.rm(part, { force: true }).catch(() => undefined);
  }
  if (saved.length === 0) return null;
  const empty = wanted.filter((category) => !saved.includes(category) && category !== 'config');
  try {
    await exclusively(async () => {
      await writeIndex([...(await indexToAddTo()), { id, createdAt: now.toISOString(), saved, empty, ...(flows ? { flows } : {}) }]);
    });
  } catch (err: unknown) {
    await removeFile(id);
    throw err;
  }
  return id;
}

export async function settleRestorePoint(id: string, replaced: readonly BackupCategoryId[], trim = true): Promise<void> {
  await exclusively(async () => {
    const points = await readIndex();
    const point = points.find((entry) => entry.id === id);
    if (!point) return;
    const took = replaced.filter((category) => point.saved.includes(category) || point.empty.includes(category));
    const settled: StoredPoint = { ...point, replaced: orderCategories(took) };
    if (!givesBack(settled)) {
      await writeIndex(points.filter((entry) => entry !== point));
      await removeFile(id);
      return;
    }
    const others = points.filter((entry) => entry !== point && givesBack(entry));
    const over = trim ? others.slice(0, Math.max(0, others.length - (RESTORE_POINT_CAP - 1))) : [];
    const { left } = await drop(points, (entry) => over.includes(entry));
    await writeIndex(left.map((entry) => (entry === point ? settled : entry)));
  });
}

export async function listRestorePoints(now = Date.now()): Promise<RestorePointInfo[]> {
  const offered: StoredPoint[] = [];
  for (const point of await exclusively(readIndex)) {
    if (givesBack(point) && (await usable(point, now))) offered.push(point);
  }
  return newestFirst(offered).map((point) => ({
    id: point.id,
    createdAt: point.createdAt,
    expiresAt: new Date(expiresAt(point)).toISOString(),
    categories: targetsOf(point),
  }));
}

export async function readRestorePoint(id: unknown, now = Date.now()): Promise<RestorePointContent | null> {
  if (typeof id !== 'string' || !ID_RE.test(id)) return null;
  const point = (await exclusively(readIndex)).find((entry) => entry.id === id);
  if (!point || !givesBack(point) || !(await usable(point, now))) return null;
  const targets = targetsOf(point);
  return {
    id: point.id,
    zipPath: zipPathOf(point.id),
    saved: point.saved.filter((category) => targets.includes(category)),
    empty: point.empty.filter((category) => targets.includes(category)),
  };
}

export async function deleteRestorePoint(id: unknown): Promise<boolean> {
  if (typeof id !== 'string' || !ID_RE.test(id)) return false;
  return exclusively(async () => {
    const { left, dropped } = await drop(await readIndex(), (point) => point.id === id);
    if (dropped.length > 0) await writeIndex(left);
    return dropped.length > 0;
  });
}

async function rewriteWithout(
  id: string, gone: readonly BackupCategoryId[], saved: readonly BackupCategoryId[],
): Promise<'done' | 'refused' | 'damaged'> {
  if (gone.some((category) => CATEGORY_DEFS[category].kind !== 'dir')) return 'damaged';
  const file = zipPathOf(id);
  const part = partPathOf(id);
  let outcome: 'refused' | 'damaged' = 'refused';
  try {
    const bytes = await fs.readFile(file).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') outcome = 'damaged';
      throw err;
    });
    outcome = 'damaged';
    const from = new AdmZip(bytes);
    const manifestEntry = from.getEntry(MANIFEST_ENTRY);
    const manifest: unknown = manifestEntry ? JSON.parse(from.readAsText(manifestEntry)) : null;
    if (!isValidManifest(manifest)) return outcome;
    const prefixes = gone.map((category) => `${CATEGORY_DEFS[category].zipPrefix}/`);
    const to = new AdmZip();
    for (const entry of from.getEntries()) {
      const name = entry.entryName.replace(/\\/g, '/');
      if (entry.isDirectory || name === MANIFEST_ENTRY || prefixes.some((prefix) => name.startsWith(prefix))) continue;
      to.addFile(name, entry.getData());
    }
    outcome = 'refused';
    const counts = Object.fromEntries(Object.entries(manifest.counts ?? {}).filter(([category]) => (saved as readonly string[]).includes(category)));
    to.addFile(MANIFEST_ENTRY, Buffer.from(JSON.stringify({ ...manifest, categories: [...saved], counts }, null, 2), 'utf-8'));
    await fs.writeFile(part, to.toBuffer());
    await fs.rename(part, file);
    return 'done';
  } catch (err: unknown) {
    sendLog(`⚠️ Could not take deleted data out of the data kept from before a restore: ${errorText(err)}`);
    return outcome;
  } finally {
    await fs.rm(part, { force: true }).catch(() => undefined);
  }
}

async function purgeFiles(points: readonly StoredPoint[], unnoted: ReadonlySet<string> = new Set()): Promise<StoredPoint[]> {
  const left: StoredPoint[] = [];
  for (const point of points) {
    const { purge, ...clean } = point;
    if (!purge) {
      left.push(point);
      continue;
    }
    const outcome = givesBack(clean) ? await rewriteWithout(point.id, purge, clean.saved) : 'damaged';
    if (outcome === 'done') left.push(clean);
    else if ((outcome === 'refused' && !unnoted.has(point.id)) || !(await removeFile(point.id))) left.push(point);
  }
  return left;
}

function mayHold(file: string, categories: readonly BackupCategoryId[]): boolean {
  if (file.endsWith('.json')) return false;
  try {
    const manifest: unknown = JSON.parse(new AdmZip(file).readAsText(MANIFEST_ENTRY));
    return !isValidManifest(manifest) || manifest.categories.some((category) => categories.includes(category));
  } catch {
    return true;
  }
}

async function removeUnlisted(
  points: readonly StoredPoint[], categories: readonly BackupCategoryId[],
): Promise<{ held: number; stuck: number }> {
  const holding = (await unlistedFiles(points)).filter(({ file }) => mayHold(file, categories));
  let stuck = 0;
  for (const { file } of holding) {
    await fs.rm(file, { force: true }).catch((err: unknown) => {
      stuck += 1;
      sendLog(`⚠️ Could not delete the data kept from before a restore: ${errorText(err)}`);
    });
  }
  return { held: holding.length, stuck };
}

export async function stripRestorePoints(categories: readonly BackupCategoryId[]): Promise<number> {
  return exclusively(async () => {
    if (!(await folderMayBeThere())) return 0;
    let points: StoredPoint[];
    let held = 0;
    try {
      points = await readIndex();
    } catch (err: unknown) {
      sendLog(`⚠️ ${errorText(err)}; deleting every copy that may hold what was deleted`);
      const removed = await removeUnlisted([], categories);
      if (removed.stuck === 0) return removed.held;
      held = removed.held;
      points = await readIndex();
    }
    const without = (list: BackupCategoryId[]): BackupCategoryId[] => list.filter((category) => !categories.includes(category));
    const touched = new Set<string>();
    const marked = points.map((point): StoredPoint => {
      const gone = point.saved.filter((category) => categories.includes(category));
      if (gone.length === 0) return point;
      touched.add(point.id);
      return {
        ...point,
        saved: without(point.saved),
        ...(point.replaced ? { replaced: without(point.replaced) } : {}),
        purge: orderCategories([...(point.purge ?? []), ...gone]),
      };
    });
    let unnoted = new Set<string>();
    if (touched.size > 0) {
      await writeIndex(marked).catch((err: unknown) => {
        unnoted = touched;
        sendLog(`⚠️ Could not note what was deleted from the data kept from before a restore: ${errorText(err)}`);
      });
    }
    const left = await purgeFiles(marked, unnoted);
    if (marked.some((point) => point.purge)) await writeIndex(left);
    await removeUnlisted(left, categories);
    return Math.max(touched.size, held);
  });
}

export async function sweepRestorePoints(now = Date.now()): Promise<number> {
  return exclusively(async () => {
    if (!(await folderMayBeThere())) return 0;
    const points = await readIndex();
    const purged = await purgeFiles(points);
    const over = new Set<StoredPoint>();
    for (const point of purged) if (!(await usable(point, now))) over.add(point);
    const { left } = await drop(purged, (point) => over.has(point));
    const went = points.length - left.length;
    if (went > 0 || points.some((point) => point.purge)) await writeIndex(left);
    for (const { file, part } of await unlistedFiles(left)) {
      const stat = await fs.stat(file).catch(() => null);
      const days = part ? 1 : RESTORE_POINT_DAYS;
      if (stat?.isFile() && now - stat.mtimeMs >= days * DAY_MS) await fs.rm(file, { force: true }).catch(() => undefined);
    }
    return went;
  });
}
