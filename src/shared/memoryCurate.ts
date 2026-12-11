export type MemoryCurateOp = 'merge' | 'rewrite' | 'remove' | 'add';

export const MEMORY_CURATE_OPS: readonly MemoryCurateOp[] = ['merge', 'rewrite', 'remove'];

export const MEMORY_SPLIT_OPS: readonly MemoryCurateOp[] = ['add', 'rewrite'];

export const MEMORY_SPLIT_SOURCE_MAX_CHARS = 12_000;

export const MEMORY_CURATE_WHY_MAX_CHARS = 200;

export const MEMORY_CURATE_NOTE_MAX_CHARS = 500;

export const MEMORY_CURATE_PRESETS = [
  { key: 'all', instruction: '' },
  {
    key: 'merge',
    instruction: 'Only merge entries that say the same thing. Do not remove or rewrite anything else.',
  },
  {
    key: 'stale',
    instruction: 'Only remove entries whose date has passed or that a newer entry has replaced. Do not merge or rewrite.',
  },
  {
    key: 'rewrite',
    instruction: 'Only rewrite entries that are wordy or vague so they say the same thing in fewer words. Do not merge or remove.',
  },
  {
    key: 'conflict',
    instruction: 'Only handle entries that contradict each other, keeping what the newer entry says. Leave every other entry alone.',
  },
] as const;

export type MemoryCuratePresetKey = typeof MEMORY_CURATE_PRESETS[number]['key'];

export type MemoryCurateDirection = MemoryCuratePresetKey | 'custom';

export interface MemoryCurateChange {
  key: string;
  op: MemoryCurateOp;
  ids: string[];
  text?: string;
  why: string;
  sure: boolean;
  before: Array<{ id: string; text: string }>;
}

export interface MemoryCurateProposal {
  id: string;
  providerUrl: string;
  changes: MemoryCurateChange[];
}

export type MemoryCurateFailure = 'empty' | 'cancelled' | 'failed';

export type MemoryCurateProposeResult =
  | { ok: true; proposal: MemoryCurateProposal }
  | { ok: false; reason: MemoryCurateFailure; error?: string };

export interface MemoryCurateProposeRequest {
  providerUrl: string;
  instruction?: string;
  feedback?: string;
  text?: string;
}

export interface MemoryCuratePick {
  key: string;
  text?: string;
}

export type MemoryCurateApplyResult =
  | {
    ok: true;
    applied: number;
    skipped: number;
    failed: number;
    undoable: boolean;
  }
  | { ok: false; reason: 'expired' };
