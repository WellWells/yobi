import type { FlowDefinition } from './types';

export const FLOW_SORT_WHY_MAX_CHARS = 200;

export const FLOW_SORT_NOTE_MAX_CHARS = 500;

export const FLOW_SORT_MAX_FLOWS = 100;

export interface FlowSortGroup {
  key: string;
  folder: string;
  isNew: boolean;
  flowIds: string[];
  why: string;
}

export interface FlowSortProposal {
  id: string;
  providerUrl: string;
  groups: FlowSortGroup[];
  leftOver: string[];
  notSent: number;
}

export type FlowSortFailure = 'empty' | 'cancelled' | 'failed';

export type FlowSortProposeResult =
  | { ok: true; proposal: FlowSortProposal }
  | { ok: false; reason: FlowSortFailure; error?: string };

export interface FlowSortProposeRequest {
  providerUrl: string;
  instruction?: string;
  feedback?: string;
}

export interface FlowSortPick {
  key: string;
  flowIds: string[];
  folder?: string;
}

export type FlowSortApplyResult =
  | {
    ok: true;
    moved: number;
    folders: number;
    skipped: number;
    failed: number;
    flows?: FlowDefinition[];
    undoable: boolean;
  }
  | { ok: false; reason: 'expired' };

export interface FlowSortUndoResult {
  ok: boolean;
  flows?: FlowDefinition[];
}
