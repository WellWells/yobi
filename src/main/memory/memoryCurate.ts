import { MEMORY_CURATE_OPS, MEMORY_CURATE_WHY_MAX_CHARS } from '../../shared/memoryCurate';
import type { MemoryCurateChange, MemoryCurateOp, MemoryCuratePick } from '../../shared/memoryCurate';
import { cleanMemoryText, memoryDedupeKey, memoryIdNumber, MEMORY_ENTRY_MAX_CHARS } from '../../shared/userMemory';
import type { UserMemoryEntry } from '../../shared/userMemory';
import { addMemoryEntry, editMemoryEntry, removeMemoryEntry } from './memoryState';
import type { UserMemoryState } from './memoryState';

export type CurateValidation = { ok: true; value: MemoryCurateChange[] } | { ok: false; error: string };

const MAX_PROPOSED_CHANGES = 60;

function idsOf(raw: Record<string, unknown>): string[] {
  const value = raw.ids ?? raw.id;
  const list = Array.isArray(value) ? value : [value];
  return [...new Set(list
    .map((item) => (typeof item === 'string' ? item.trim().replace(/^\[|\]$/g, '').toLowerCase() : ''))
    .filter((id) => Number.isFinite(memoryIdNumber(id))))];
}

type Checked = { change: Omit<MemoryCurateChange, 'key'> } | { reject: string };

function checkText(
  raw: unknown,
  label: string,
  exceptIds: readonly string[],
  entries: ReadonlyMap<string, UserMemoryEntry>,
  claimedTexts: ReadonlySet<string>,
): { text: string } | { reject: string } {
  const text = cleanMemoryText(String(raw ?? ''));
  if (!text) return { reject: `${label} has no text` };
  if (text.length > MEMORY_ENTRY_MAX_CHARS) return { reject: `${label} is longer than ${MEMORY_ENTRY_MAX_CHARS} characters` };
  const key = memoryDedupeKey(text);
  const clash = [...entries.values()].find((entry) => !exceptIds.includes(entry.id) && memoryDedupeKey(entry.text) === key);
  if (clash || claimedTexts.has(key)) return { reject: `${label} repeats ${clash?.id ?? 'another change'}` };
  return { text };
}

function checkChange(
  raw: unknown,
  entries: ReadonlyMap<string, UserMemoryEntry>,
  used: ReadonlySet<string>,
  claimedTexts: ReadonlySet<string>,
  allowed: readonly MemoryCurateOp[],
): Checked {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { reject: 'a change is not an object' };
  const item = raw as Record<string, unknown>;
  const op = String(item.op ?? '').trim().toLowerCase() as MemoryCurateOp;
  if (!allowed.includes(op)) return { reject: `op "${String(item.op ?? '')}" is not one of ${allowed.join(', ')}` };
  const why = cleanMemoryText(String(item.why ?? item.reason ?? '')).slice(0, MEMORY_CURATE_WHY_MAX_CHARS);
  const sure = item.sure !== false;
  if (op === 'add') {
    const checked = checkText(item.text, 'an add', [], entries, claimedTexts);
    return 'reject' in checked ? checked : { change: { op, ids: [], text: checked.text, why, sure, before: [] } };
  }
  const ids = idsOf(item);
  const unknown = ids.find((id) => !entries.has(id));
  if (ids.length === 0 || unknown) return { reject: `${op} names an id that does not exist${unknown ? ` (${unknown})` : ''}` };
  const taken = ids.find((id) => used.has(id));
  if (taken) return { reject: `${taken} already appears in an earlier change` };
  if (op === 'merge' && ids.length < 2) return { reject: 'a merge needs at least two ids' };
  if (op === 'rewrite' && ids.length !== 1) return { reject: 'a rewrite takes exactly one id' };

  const before = ids.map((id) => ({ id, text: entries.get(id)!.text }));
  if (op === 'remove') return { change: { op, ids, why, sure, before } };

  const checked = checkText(item.text, `${op} of ${ids.join(', ')}`, ids, entries, claimedTexts);
  if ('reject' in checked) return checked;
  const { text } = checked;
  if (op === 'rewrite' && memoryDedupeKey(text) === memoryDedupeKey(before[0].text)) return { reject: `rewrite of ${ids[0]} does not change it` };
  return { change: { op, ids, text, why, sure, before } };
}

export function validateCurateReply(
  json: unknown,
  entries: readonly UserMemoryEntry[],
  allowed: readonly MemoryCurateOp[] = MEMORY_CURATE_OPS,
): CurateValidation {
  if (!json || typeof json !== 'object' || Array.isArray(json) || !Array.isArray((json as Record<string, unknown>).changes)) {
    return { ok: false, error: 'Reply with one JSON object that has a "changes" array' };
  }
  const proposed = ((json as Record<string, unknown>).changes as unknown[]).slice(0, MAX_PROPOSED_CHANGES);
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const used = new Set<string>();
  const claimedTexts = new Set<string>();
  const changes: MemoryCurateChange[] = [];
  const rejects: string[] = [];
  for (const raw of proposed) {
    const checked = checkChange(raw, byId, used, claimedTexts, allowed);
    if ('reject' in checked) {
      rejects.push(checked.reject);
      continue;
    }
    for (const id of checked.change.ids) used.add(id);
    if (checked.change.text) claimedTexts.add(memoryDedupeKey(checked.change.text));
    changes.push({ key: `c${changes.length + 1}`, ...checked.change });
  }
  if (proposed.length > 0 && changes.length === 0) {
    return { ok: false, error: `None of the proposed changes could be used: ${rejects.slice(0, 3).join('; ')}` };
  }
  return { ok: true, value: changes };
}

function stillAsProposed(state: UserMemoryState, change: MemoryCurateChange): boolean {
  return change.before.every((item) => state.entries.find((entry) => entry.id === item.id)?.text === item.text);
}

function applyOne(
  state: UserMemoryState,
  change: MemoryCurateChange,
  pick: MemoryCuratePick,
  now: string,
): UserMemoryState | null {
  if (change.op === 'remove') {
    return change.ids.reduce<UserMemoryState | null>((next, id) => {
      if (!next) return null;
      const removed = removeMemoryEntry(next, id);
      return removed.ok ? removed.state : null;
    }, state);
  }
  const text = pick.text !== undefined ? cleanMemoryText(pick.text) : change.text ?? '';
  if (change.op === 'add') {
    const added = addMemoryEntry(state, text, { source: 'manual', now });
    return added.ok ? added.state : null;
  }
  const byUser = pick.text !== undefined && text !== change.text;
  const survivor = [...change.ids].sort((a, b) => memoryIdNumber(a) - memoryIdNumber(b))[0];
  const createdAt = change.ids
    .map((id) => state.entries.find((entry) => entry.id === id)?.createdAt ?? '')
    .filter((value) => Number.isFinite(Date.parse(value)))
    .sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  let next: UserMemoryState | null = state;
  for (const id of change.ids) {
    if (id === survivor || !next) continue;
    const removed = removeMemoryEntry(next, id);
    next = removed.ok ? removed.state : null;
  }
  if (!next) return null;
  const edited = editMemoryEntry(next, survivor, text, { now, byUser });
  if (!edited.ok) return null;
  if (!createdAt) return edited.state;
  return {
    ...edited.state,
    entries: edited.state.entries.map((entry) => (entry.id === survivor ? { ...entry, createdAt } : entry)),
  };
}

export interface CurationOutcome {
  state: UserMemoryState;
  applied: number;
  skipped: number;
  failed: number;
}

export function applyCuration(
  state: UserMemoryState,
  changes: readonly MemoryCurateChange[],
  picks: readonly MemoryCuratePick[],
  now: string,
): CurationOutcome {
  const picked = new Map(picks.map((pick) => [pick.key, pick]));
  let next = state;
  let applied = 0;
  let skipped = 0;
  let failed = 0;
  for (const change of changes) {
    const pick = picked.get(change.key);
    if (!pick) continue;
    if (!stillAsProposed(next, change)) {
      skipped += 1;
      continue;
    }
    const result = applyOne(next, change, pick, now);
    if (result) {
      next = result;
      applied += 1;
    } else {
      failed += 1;
    }
  }
  return { state: next, applied, skipped, failed };
}

export interface CurationUndo {
  before: UserMemoryEntry[];
  after: UserMemoryEntry[];
}

export function sameEntries(a: readonly UserMemoryEntry[], b: readonly UserMemoryEntry[]): boolean {
  return a.length === b.length && a.every((entry, index) => {
    const other = b[index];
    return entry.id === other.id && entry.text === other.text && entry.updatedAt === other.updatedAt && entry.createdAt === other.createdAt;
  });
}

export function undoCuration(state: UserMemoryState, undo: CurationUndo): UserMemoryState | null {
  if (!sameEntries(state.entries, undo.after)) return null;
  return { ...state, entries: undo.before.map((entry) => ({ ...entry })) };
}
