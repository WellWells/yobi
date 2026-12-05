import type { SkillInstance, SkillType } from '../../../../../shared/types';
import type { StepSearchEntry, StepSearchField } from '../stepSummary';
import { foldForSearch, searchTerms, termRanges, termsIn } from '../../../utils/searchTerms';

const OPENERS: ReadonlySet<SkillType> = new Set<SkillType>(['loop', 'if']);
const CLOSERS: ReadonlySet<SkillType> = new Set<SkillType>(['end_loop', 'end_if']);

export interface RowText {
  primary: string;
  secondary?: string;
  state?: 'ok' | 'unset' | 'error' | 'warning';
  issue?: string;
}

export interface OutlineRow {
  step: SkillInstance;
  index: number;
  depth: number;
  ancestors: string[];
  owner?: string;
  childCount?: number;
  sectionCount?: number;
}

export function outlineRows(steps: readonly SkillInstance[]): OutlineRow[] {
  const rows: OutlineRow[] = [];
  const stack: { id: string; type: SkillType; row: OutlineRow }[] = [];
  steps.forEach((step, index) => {
    if (CLOSERS.has(step.type)) {
      const want = step.type === 'end_loop' ? 'loop' : 'if';
      const at = stack.map((frame) => frame.type).lastIndexOf(want);
      const owner = at >= 0 ? stack[at] : undefined;
      if (owner) {
        owner.row.childCount = index - owner.row.index - 1;
        stack.splice(at);
      }
      rows.push({ step, index, depth: stack.length, ancestors: stack.map((frame) => frame.id), owner: owner?.id });
      return;
    }
    const row: OutlineRow = { step, index, depth: stack.length, ancestors: stack.map((frame) => frame.id) };
    if (step.type === 'break' || step.type === 'continue') {
      row.owner = [...stack].reverse().find((frame) => frame.type === 'loop')?.id;
    }
    rows.push(row);
    if (OPENERS.has(step.type)) stack.push({ id: step.id, type: step.type, row });
  });
  rows.forEach((row, i) => {
    if (row.step.type !== 'comment') return;
    let count = 0;
    for (let j = i + 1; j < rows.length; j++) {
      const next = rows[j];
      if (next.depth < row.depth) break;
      if (next.step.type === 'comment' && next.depth <= row.depth) break;
      count++;
    }
    row.sectionCount = count;
  });
  return rows;
}

export function hiddenByFold(rows: readonly OutlineRow[], folded: ReadonlySet<string>): Set<string> {
  const hidden = new Set<string>();
  rows.forEach((row, i) => {
    if (!folded.has(row.step.id)) return;
    const count = row.childCount !== undefined ? row.childCount + 1 : (row.sectionCount ?? 0);
    for (let j = i + 1; j <= i + count && j < rows.length; j++) hidden.add(rows[j].step.id);
  });
  return hidden;
}

export interface GuardBlock {
  action: SkillInstance;
  endId: string;
}

export function guardBlocks(rows: readonly OutlineRow[]): Map<string, GuardBlock> {
  const guards = new Map<string, GuardBlock>();
  rows.forEach((row, i) => {
    if (row.step.type !== 'if' || row.childCount !== 1) return;
    const action = rows[i + 1];
    const end = rows[i + 2];
    if (!action || !end) return;
    if (action.step.type !== 'continue' && action.step.type !== 'break') return;
    if (end.step.type !== 'end_if' || end.owner !== row.step.id) return;
    guards.set(row.step.id, { action: action.step, endId: end.step.id });
  });
  return guards;
}

export function hiddenByGuards(
  guards: ReadonlyMap<string, GuardBlock>,
  open: ReadonlySet<string>,
): Set<string> {
  const hidden = new Set<string>();
  guards.forEach((guard, id) => {
    if (open.has(id)) return;
    hidden.add(guard.action.id);
    hidden.add(guard.endId);
  });
  return hidden;
}

export interface RowMatch {
  field: StepSearchField;
  before: string;
  hit: string;
  after: string;
}

const CONTEXT_CHARS = 12;

function excerpt(text: string, at: number, end: number): Omit<RowMatch, 'field'> {
  const flat = (part: string): string => part.replace(/\s+/g, ' ');
  const before = flat(text.slice(0, at)).trimStart();
  const after = flat(text.slice(end)).trimEnd();
  const from = Math.max(0, before.length - CONTEXT_CHARS);
  const to = Math.min(after.length, CONTEXT_CHARS);
  return {
    before: `${from > 0 ? '…' : ''}${before.slice(from)}`,
    hit: flat(text.slice(at, end)),
    after: `${after.slice(0, to)}${to < after.length ? '…' : ''}`,
  };
}

export type FoldedEntry = StepSearchEntry & { folded: string };

export function foldEntries(entries: readonly StepSearchEntry[]): FoldedEntry[] {
  return entries.map((entry) => ({ ...entry, folded: foldForSearch(entry.text) }));
}

export function matchRow(entries: readonly (StepSearchEntry | FoldedEntry)[], query: string | readonly string[]): RowMatch | null {
  const terms = typeof query === 'string' ? searchTerms(query) : query;
  if (terms.length === 0) return null;
  const folded = foldedOf(entries);
  if (!terms.every((term) => folded.some((text) => text.includes(term)))) return null;
  return quoteHit(entries, terms, folded);
}

function foldedOf(entries: readonly (StepSearchEntry | FoldedEntry)[]): string[] {
  return entries.map((entry) => ('folded' in entry ? entry.folded : foldForSearch(entry.text)));
}

export function quoteHit(entries: readonly (StepSearchEntry | FoldedEntry)[], terms: readonly string[], folded = foldedOf(entries)): RowMatch | null {
  let best = -1;
  let bestCount = 0;
  folded.forEach((text, i) => {
    const count = termsIn(text, terms);
    if (count > bestCount) {
      best = i;
      bestCount = count;
    }
  });
  if (best < 0) return null;
  const entry = entries[best];
  if (!entry.excerpt) return { field: entry.field, before: '', hit: '', after: '' };
  const [first] = termRanges(entry.text, terms, folded[best]);
  return { field: entry.field, ...excerpt(entry.text, first[0], first[1]) };
}

export function searchRows(
  rows: readonly OutlineRow[],
  matches: ReadonlyMap<string, RowMatch>,
): { row: OutlineRow; context: boolean }[] {
  const keep = new Set<string>();
  for (const row of rows) {
    if (!matches.has(row.step.id)) continue;
    keep.add(row.step.id);
    row.ancestors.forEach((id) => keep.add(id));
  }
  return rows.filter((row) => keep.has(row.step.id)).map((row) => ({ row, context: !matches.has(row.step.id) }));
}

export function selectionAfterDelete(rows: readonly OutlineRow[], deletedId: string): string | undefined {
  const at = rows.findIndex((row) => row.step.id === deletedId);
  if (at < 0) return undefined;
  const row = rows[at];
  const parent = row.ancestors[row.ancestors.length - 1];
  const sibling = (r: OutlineRow): boolean => r.ancestors[r.ancestors.length - 1] === parent && !CLOSERS.has(r.step.type);
  const end = row.childCount !== undefined ? at + row.childCount + 1 : at;
  const next = rows.slice(end + 1).find(sibling);
  if (next) return next.step.id;
  const prev = [...rows.slice(0, at)].reverse().find(sibling);
  return prev?.step.id ?? parent;
}

const REF_HEAD = /\{\{\s*([A-Za-z_][\w-]*)/g;

export function usedBy(steps: readonly SkillInstance[]): Map<string, number[]> {
  const producer = new Map<string, string>();
  const users = new Map<string, number[]>();
  steps.forEach((step, index) => {
    const seen = new Set<string>();
    for (const value of Object.values(step.config)) {
      if (typeof value !== 'string') continue;
      for (const match of value.matchAll(REF_HEAD)) {
        const owner = producer.get(match[1]);
        if (!owner || owner === step.id || seen.has(owner)) continue;
        seen.add(owner);
        users.set(owner, [...(users.get(owner) ?? []), index + 1]);
      }
    }
    if (step.outputKey?.trim()) producer.set(step.outputKey.trim(), step.id);
  });
  return users;
}
