import type { BackupCategoryId } from '../../shared/types';
import type { KeptFlowIds } from '../flow/types';
import { errorText } from '../../shared/errorText';
import { Mutex } from '../flow/lanes';
import { sendLog } from '../helpers';
import { applyBackup, applyRestorePoint } from './importer';
import type { ApplyBackupDeps, ApplyBackupResult } from './importer';
import {
  createRestorePoint,
  deleteRestorePoint,
  keptRestoreFlows,
  readRestorePoint,
  settleRestorePoint,
  sweepRestorePoints,
} from './restorePoints';

const DAY_MS = 24 * 60 * 60_000;

export interface RestoreDeps extends Pick<ApplyBackupDeps, 'replaceFlows'> {
  applied?: (result: ApplyBackupResult) => Promise<void>;
}

export class NotKeptError extends Error {
  constructor(readonly reason: unknown) {
    super(`What is here now could not be saved first: ${errorText(reason)}`);
    this.name = 'NotKeptError';
  }
}

export class RestoreBusyError extends Error {
  constructor() {
    super('Another restore is still running');
    this.name = 'RestoreBusyError';
  }
}

const turn = new Mutex();
let underWay: Promise<void> | null = null;

export function restoreUnderWay(): Promise<void> | null {
  return underWay;
}

export async function flowsStillKept(): Promise<KeptFlowIds | null> {
  return underWay ? null : keptRestoreFlows();
}

async function oneRestoreAtATime<T>(work: () => Promise<T>): Promise<T> {
  if (underWay) throw new RestoreBusyError();
  let over = (): void => undefined;
  underWay = new Promise((resolve) => { over = resolve; });
  try {
    return await turn.runExclusive(work);
  } finally {
    underWay = null;
    over();
  }
}

async function keep(categories: readonly BackupCategoryId[]): Promise<string | null> {
  try {
    return await createRestorePoint(categories);
  } catch (err: unknown) {
    throw new NotKeptError(err);
  }
}

async function settle(id: string, replaced: readonly BackupCategoryId[], trim = true): Promise<void> {
  await settleRestorePoint(id, replaced, trim).catch((err: unknown) => {
    sendLog(`⚠️ Could not note what a restore replaced: ${errorText(err)}`);
  });
}

async function tell(deps: RestoreDeps, result: ApplyBackupResult): Promise<void> {
  try {
    await deps.applied?.(result);
  } catch (err: unknown) {
    sendLog(`⚠️ Could not bring the app in line with what was restored: ${errorText(err)}`);
  }
}

function replacedBy(result: ApplyBackupResult): BackupCategoryId[] {
  return [...result.restored, ...result.stranded.map((item) => item.category)];
}

export function restoreKeepingCurrent(
  zipPath: string,
  requested: BackupCategoryId[],
  deps: RestoreDeps,
): Promise<ApplyBackupResult> {
  return oneRestoreAtATime(async () => {
    const kept: { id: string | null } = { id: null };
    const result = await applyBackup(zipPath, requested, {
      replaceFlows: deps.replaceFlows,
      beforeReplace: async (categories) => { kept.id = await keep(categories); },
    });
    if (kept.id) await settle(kept.id, replacedBy(result));
    await tell(deps, result);
    return result;
  });
}

export function undoRestore(id: unknown, deps: RestoreDeps): Promise<ApplyBackupResult | null> {
  return oneRestoreAtATime(async () => {
    const point = await readRestorePoint(id);
    if (!point) return null;
    const kept = await keep([...point.saved, ...point.empty]);
    let result: ApplyBackupResult;
    try {
      result = await applyRestorePoint(point, { replaceFlows: deps.replaceFlows });
    } catch (err: unknown) {
      if (kept) await settle(kept, []);
      throw err;
    }
    const whole = result.failed.length === 0 && !result.lostSecrets && !result.foldersNotWritten;
    if (result.lostSecrets) sendLog('⚠️ Some keys kept from before a restore could not be decrypted now; the copy stays so they can be put back later');
    if (whole) {
      await deleteRestorePoint(point.id).catch((err: unknown) => {
        sendLog(`⚠️ Could not delete the data kept from before a restore: ${errorText(err)}`);
      });
    }
    if (kept) await settle(kept, replacedBy(result), whole);
    await tell(deps, result);
    return result;
  });
}

export function whileNotRestoring<T>(work: () => Promise<T>): Promise<T> {
  return turn.runExclusive(work);
}

export function forgetRestorePoint(id: unknown): Promise<boolean> {
  return turn.runExclusive(() => deleteRestorePoint(id));
}

let sweepTimer: ReturnType<typeof setInterval> | null = null;

export function startRestorePointSweep(onSwept: () => void): void {
  if (sweepTimer) return;
  const sweep = (): void => {
    void turn.runExclusive(() => sweepRestorePoints())
      .then((count) => { if (count > 0) onSwept(); })
      .catch((err: unknown) => {
        sendLog(`⚠️ Could not clean up the data kept from before a restore: ${errorText(err)}`);
      });
  };
  sweep();
  sweepTimer = setInterval(sweep, DAY_MS);
  sweepTimer.unref?.();
}
