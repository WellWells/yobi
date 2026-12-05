import type { FlowDefinition } from './types';

export type AiNameScope = 'chat' | 'flow';

export type AiNameSource =
  | { kind: 'conversation'; path: string }
  | { kind: 'document'; path: string }
  | { kind: 'category'; scope: AiNameScope; items: string[]; taken: string[] }
  | { kind: 'flow'; flow: FlowDefinition }
  | { kind: 'step'; material: string };

export type AiNameKind = AiNameSource['kind'];

export interface AiNameRequest {
  id: string;
  providerUrl: string;
  source: AiNameSource;
}

export type AiNameResult =
  | { ok: true; name: string }
  | { ok: false; reason: 'cancelled' }
  | { ok: false; reason: 'failed'; error: string };

export const AI_NAME_CATEGORY_MAX_ITEMS = 40;
export const AI_NAME_ITEM_MAX_CHARS = 80;
const TAKEN_MAX = 100;
const STEP_SOURCE_MAX_CHARS = 2_000;

export function categoryAiSource(
  scope: AiNameScope, name: string, items: readonly string[], names: readonly string[],
): AiNameSource | null {
  const kept = items.map((item) => item.trim()).filter(Boolean).slice(0, AI_NAME_CATEGORY_MAX_ITEMS);
  if (kept.length === 0) return null;
  return { kind: 'category', scope, items: kept, taken: names.filter((other) => other !== name) };
}

export function flowAiSource(flow: FlowDefinition): AiNameSource | null {
  if (!flow.description?.trim() && (flow.steps ?? []).length === 0) return null;
  return { kind: 'flow', flow };
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function stringList(value: unknown, max: number): string[] | null {
  if (!Array.isArray(value) || !value.every(isString)) return null;
  return value.slice(0, max);
}

function parseSource(raw: unknown): AiNameSource | null {
  if (!raw || typeof raw !== 'object') return null;
  const source = raw as Record<string, unknown>;
  switch (source.kind) {
    case 'conversation':
    case 'document':
      return isString(source.path) && source.path ? { kind: source.kind, path: source.path } : null;
    case 'category': {
      if (source.scope !== 'chat' && source.scope !== 'flow') return null;
      const items = stringList(source.items, AI_NAME_CATEGORY_MAX_ITEMS);
      const taken = stringList(source.taken, TAKEN_MAX);
      return items && taken ? { kind: 'category', scope: source.scope, items, taken } : null;
    }
    case 'flow': {
      const flow = source.flow as Partial<FlowDefinition> | undefined;
      if (!flow || typeof flow !== 'object' || !Array.isArray(flow.steps)) return null;
      return { kind: 'flow', flow: flow as FlowDefinition };
    }
    case 'step':
      return isString(source.material) && source.material.trim() ? { kind: 'step', material: source.material.slice(0, STEP_SOURCE_MAX_CHARS) } : null;
    default:
      return null;
  }
}

export function parseAiNameRequest(raw: unknown): AiNameRequest | null {
  if (!raw || typeof raw !== 'object') return null;
  const request = raw as Record<string, unknown>;
  if (!isString(request.id) || !request.id || !isString(request.providerUrl) || !request.providerUrl) return null;
  const source = parseSource(request.source);
  return source ? { id: request.id, providerUrl: request.providerUrl, source } : null;
}
