import type { AgentFlowStepRef, FlowDefinition } from './types';
import { isVersionId } from './conversationHistory';

export type FlowVersionSource = 'initial' | 'user' | 'ai-edit' | 'ai-build' | 'import' | 'restore';
export const FLOW_VERSION_SOURCES: readonly FlowVersionSource[] = ['initial', 'user', 'ai-edit', 'ai-build', 'import', 'restore'];
export type FlowSaveSource = 'user' | 'import';

export type FlowSaveReply = FlowDefinition | { savedSince: FlowDefinition } | null;

export const FLOW_VERSION_CAP = 50;
export const FLOW_ID_RE = /^[A-Za-z0-9_-]{1,100}$/;

export interface FlowSaveOrigin {
  source: Exclude<FlowVersionSource, 'initial'>;
  restoredFrom?: string;
}

export interface FlowChangeSummary {
  added: AgentFlowStepRef[];
  removed: AgentFlowStepRef[];
  changed: AgentFlowStepRef[];
  renamedFrom?: string;
  trigger: boolean;
  description?: boolean;
  variables?: boolean;
  order?: boolean;
}

export interface FlowVersionRecord {
  vid: string;
  at: string;
  source: FlowVersionSource;
  summary: FlowChangeSummary | null;
  restoredFrom?: string;
  flow: FlowDefinition;
}

export interface FlowVersionView {
  vid: string;
  at: string;
  source: FlowVersionSource;
  summary: FlowChangeSummary | null;
  restoredFrom?: string;
  name: string;
  toCurrent: FlowChangeSummary;
  current: boolean;
}

export type FlowVersionList = { ok: true; versions: FlowVersionView[] } | { ok: false };

export type FlowVersionRestoreResult =
  | { ok: true; flow: FlowDefinition; paused: boolean }
  | { ok: false; reason: 'missing' | 'failed' };

export function isHistoryFlowId(value: unknown): value is string {
  return typeof value === 'string' && FLOW_ID_RE.test(value);
}

export function parseFlowSaveSource(value: unknown): FlowSaveSource {
  return value === 'import' ? 'import' : 'user';
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    const record = item as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
  });
}

export function flowContentKey(flow: FlowDefinition): string {
  const { updatedAt: _updated, createdAt: _created, enabled: _enabled, ...content } = flow;
  return stableStringify(content);
}

export function sameFlowContent(a: FlowDefinition, b: FlowDefinition): boolean {
  return flowContentKey(a) === flowContentKey(b);
}

export function isEmptyFlowChange(summary: FlowChangeSummary): boolean {
  return summary.added.length === 0 && summary.removed.length === 0 && summary.changed.length === 0
    && !summary.renamedFrom && !summary.trigger && !summary.description && !summary.variables && !summary.order;
}

export function flowVersionNoneKey(version: Pick<FlowVersionView, 'source' | 'summary'>): string {
  if (version.source === 'initial') return 'flow.versions.initialState';
  return version.summary ? 'flow.versions.noChange' : 'flow.versions.created';
}

function isFlow(value: unknown): value is FlowDefinition {
  if (!value || typeof value !== 'object') return false;
  const flow = value as Record<string, unknown>;
  return typeof flow.id === 'string' && typeof flow.name === 'string' && Array.isArray(flow.steps)
    && Boolean(flow.trigger) && typeof flow.trigger === 'object';
}

function isRecord(value: unknown): value is FlowVersionRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return isVersionId(record.vid)
    && typeof record.at === 'string'
    && FLOW_VERSION_SOURCES.includes(record.source as FlowVersionSource)
    && (record.summary === null || (typeof record.summary === 'object' && record.summary !== null))
    && isFlow(record.flow);
}

export function parseFlowVersionRecords(value: unknown): FlowVersionRecord[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.filter(isRecord).filter((record) => !seen.has(record.vid) && Boolean(seen.add(record.vid)));
}

export function versionStepIds(records: readonly FlowVersionRecord[]): Set<string> {
  const ids = new Set<string>();
  for (const record of records) {
    for (const step of record.flow.steps) {
      if (typeof step?.id === 'string') ids.add(step.id);
    }
  }
  return ids;
}
