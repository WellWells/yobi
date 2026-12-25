import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { BACKUP_CATEGORY_IDS } from '../../shared/types';
import type { BackupCategoryId } from '../../shared/types';
import type { KeptFlowIds } from '../flow/types';
import { errorText } from '../../shared/errorText';
import { RESTORE_POINT_DAYS } from '../../shared/restorePoints';
import { writeFileAtomic } from '../atomicWrite';
import { Mutex } from '../flow/lanes';
import { sendLog } from '../helpers';
import { isThere } from './fsUtils';
import { orderCategories } from './manifest';
import { restorePointsDir } from './restorePointPaths';

export const DAY_MS = 24 * 60 * 60_000;
const INDEX_FILE = 'index.json';
const READ_TRIES = 3;
const READ_RETRY_MS = 150;
export const ID_RE = /^rp-[0-9a-z]{6,12}-[0-9a-f]{8}$/;
const PART_RE = /^rp-[0-9a-z-]+\.part$/;
const WHOLE_RE = /^(rp-[0-9a-z-]+\.zip|index\.corrupt-\d+\.json)$/;

export interface StoredPoint {
  id: string;
  createdAt: string;
  saved: BackupCategoryId[];
  empty: BackupCategoryId[];
  replaced?: BackupCategoryId[];
  purge?: BackupCategoryId[];
  flows?: KeptFlowIds;
}

class IndexUnreadError extends Error {
  constructor(readonly corrupt: boolean, cause: unknown) {
    super(`The list of the data kept from before a restore could not be read: ${errorText(cause)}`);
    this.name = 'IndexUnreadError';
  }
}

const lock = new Mutex();

export function exclusively<T>(work: () => Promise<T>): Promise<T> {
  return lock.runExclusive(work);
}

function indexPath(): string {
  return path.join(restorePointsDir(), INDEX_FILE);
}

export function zipPathOf(id: string): string {
  return path.join(restorePointsDir(), `${id}.zip`);
}

export function partPathOf(id: string): string {
  return path.join(restorePointsDir(), `${id}.part`);
}

function categoriesOf(value: unknown): BackupCategoryId[] | null {
  if (!Array.isArray(value)) return null;
  if (value.some((id) => !(BACKUP_CATEGORY_IDS as readonly unknown[]).includes(id))) return null;
  return orderCategories(value as BackupCategoryId[]);
}

function idsOf(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((id) => typeof id === 'string') ? value as string[] : null;
}

function flowIdsOf(value: unknown): KeptFlowIds | undefined {
  const note = value as Partial<KeptFlowIds> | null | undefined;
  const flowIds = idsOf(note?.flowIds);
  const stepIds = idsOf(note?.stepIds);
  return flowIds && stepIds ? { flowIds, stepIds } : undefined;
}

function asPoints(points: readonly unknown[]): StoredPoint[] {
  const out: StoredPoint[] = [];
  for (const raw of points) {
    const point = raw as Partial<StoredPoint> | null;
    if (typeof point?.id !== 'string' || !ID_RE.test(point.id)) continue;
    if (typeof point.createdAt !== 'string' || Number.isNaN(Date.parse(point.createdAt))) continue;
    const saved = categoriesOf(point.saved);
    const empty = categoriesOf(point.empty);
    const purge = point.purge === undefined ? [] : categoriesOf(point.purge);
    if (!saved || !empty || !purge || saved.length + purge.length === 0) continue;
    const replaced = point.replaced === undefined ? undefined : categoriesOf(point.replaced);
    if (replaced === null) continue;
    const flows = flowIdsOf(point.flows);
    out.push({
      id: point.id, createdAt: point.createdAt, saved, empty,
      ...(replaced ? { replaced } : {}),
      ...(purge.length > 0 ? { purge } : {}),
      ...(flows ? { flows } : {}),
    });
  }
  return out;
}

async function readIndexText(): Promise<string | null> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await fs.readFile(indexPath(), 'utf-8');
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      if (attempt >= READ_TRIES) throw new IndexUnreadError(false, err);
      await new Promise((resolve) => setTimeout(resolve, READ_RETRY_MS));
    }
  }
}

export async function readIndex(): Promise<StoredPoint[]> {
  const text = await readIndexText();
  if (text === null) return [];
  let points: unknown;
  try {
    points = (JSON.parse(text) as { points?: unknown } | null)?.points;
  } catch (err: unknown) {
    throw new IndexUnreadError(true, err);
  }
  if (!Array.isArray(points)) throw new IndexUnreadError(true, 'not a list');
  return asPoints(points);
}

export async function writeIndex(points: StoredPoint[]): Promise<void> {
  await fs.mkdir(restorePointsDir(), { recursive: true });
  await writeFileAtomic(indexPath(), JSON.stringify({ points }, null, 2));
}

export async function indexToAddTo(): Promise<StoredPoint[]> {
  try {
    return await readIndex();
  } catch (err: unknown) {
    if (!(err instanceof IndexUnreadError) || !err.corrupt) throw err;
    const aside = `index.corrupt-${Date.now()}.json`;
    await fs.rename(indexPath(), path.join(restorePointsDir(), aside));
    sendLog(`⚠️ ${err.message}; kept as ${aside}`);
    return [];
  }
}

export async function removeFile(id: string): Promise<boolean> {
  try {
    await fs.rm(zipPathOf(id), { force: true });
    return true;
  } catch (err: unknown) {
    sendLog(`⚠️ Could not delete the data kept from before a restore: ${errorText(err)}`);
    return false;
  }
}

export async function drop(
  points: readonly StoredPoint[],
  gone: (point: StoredPoint) => boolean,
): Promise<{ left: StoredPoint[]; dropped: StoredPoint[] }> {
  const left: StoredPoint[] = [];
  const dropped: StoredPoint[] = [];
  for (const point of points) {
    if (gone(point) && (await removeFile(point.id))) dropped.push(point);
    else left.push(point);
  }
  return { left, dropped };
}

export function folderMayBeThere(): Promise<boolean> {
  return isThere(restorePointsDir()).catch(() => true);
}

export async function unlistedFiles(points: readonly StoredPoint[]): Promise<Array<{ file: string; part: boolean }>> {
  const dir = restorePointsDir();
  const named = new Set(points.map((point) => `${point.id}.zip`));
  const out: Array<{ file: string; part: boolean }> = [];
  for (const name of await fs.readdir(dir)) {
    if (named.has(name)) continue;
    const part = PART_RE.test(name);
    if (part || WHOLE_RE.test(name)) out.push({ file: path.join(dir, name), part });
  }
  return out;
}

export function expiresAt(point: StoredPoint): number {
  return Date.parse(point.createdAt) + RESTORE_POINT_DAYS * DAY_MS;
}

export function targetsOf(point: StoredPoint): BackupCategoryId[] {
  return point.replaced ?? orderCategories([...point.saved, ...point.empty]);
}

export function givesBack(point: StoredPoint): boolean {
  return targetsOf(point).some((category) => point.saved.includes(category));
}

export async function usable(point: StoredPoint, now: number): Promise<boolean> {
  return expiresAt(point) > now && (await isThere(zipPathOf(point.id)).catch(() => true));
}

export function newestFirst(points: readonly StoredPoint[]): StoredPoint[] {
  return [...points].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}
