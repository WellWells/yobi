import { fnv1a } from '../fnv1a';
import { diffBlocks, mapIndex, nearestRun, rangesTouch, runAt, type BlockHunk, type MergeConflict } from './notionDiff';

export function conflictKey(conflict: MergeConflict): string {
  return `${conflict.at}-${fnv1a([conflict.base, conflict.local, conflict.remote].map((side) => side.join('\n')).join('\u0000'))}`;
}

function remoteRange(conflict: MergeConflict): { start: number; end: number } {
  return { start: conflict.at, end: conflict.at + conflict.remote.length };
}

export function liveConflicts(conflicts: readonly MergeConflict[], local: readonly string[], base: readonly string[]): MergeConflict[] {
  const live: MergeConflict[] = [];
  for (const conflict of conflicts) {
    if (!runAt(base, conflict.remote, conflict.at)) continue;
    if (conflict.local.length === 0) {
      live.push({ ...conflict, localAt: Math.min(conflict.localAt, local.length) });
      continue;
    }
    const localAt = nearestRun(local, conflict.local, conflict.localAt);
    if (localAt >= 0) live.push({ ...conflict, localAt });
  }
  return live;
}

export function hunkInConflict(hunk: BlockHunk, conflicts: readonly MergeConflict[]): boolean {
  return conflicts.some((conflict) => rangesTouch(hunk, remoteRange(conflict)));
}

export function carryConflicts(
  conflicts: readonly MergeConflict[],
  oldBase: readonly string[],
  newBase: readonly string[],
  merged: readonly string[],
): MergeConflict[] {
  if (conflicts.length === 0) return [];
  const changes = diffBlocks(oldBase, newBase);
  const carried: MergeConflict[] = [];
  for (const conflict of conflicts) {
    const at = mapIndex(conflict.at, conflict.remote.length, changes);
    if (at === null || !runAt(newBase, conflict.remote, at)) continue;
    if (conflict.local.length === 0) {
      carried.push({ ...conflict, at, localAt: Math.min(conflict.localAt, merged.length) });
      continue;
    }
    const localAt = nearestRun(merged, conflict.local, conflict.localAt);
    if (localAt >= 0) carried.push({ ...conflict, at, localAt });
  }
  return carried;
}

export function withTheirs(local: readonly string[], conflict: MergeConflict): string[] | null {
  if (conflict.local.length === 0) {
    const at = Math.min(Math.max(conflict.localAt, 0), local.length);
    return [...local.slice(0, at), ...conflict.remote, ...local.slice(at)];
  }
  if (!runAt(local, conflict.local, conflict.localAt)) return null;
  const at = conflict.localAt;
  return [...local.slice(0, at), ...conflict.remote, ...local.slice(at + conflict.local.length)];
}

export function uniqueConflicts(conflicts: readonly MergeConflict[]): MergeConflict[] {
  const seen = new Set<string>();
  return conflicts.filter((conflict) => {
    const key = conflictKey(conflict);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
