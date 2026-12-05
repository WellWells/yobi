import { randomUUID } from 'node:crypto';
import type { CheckpointStore } from './checkpoint';
import { Mutex } from './lanes';
import { currentSeenLedger, type SeenOutcome } from './seenLedger';
import { sendLog } from '../helpers';

export interface SeenEntry {
  link: string;
  seenAt: string;
}

export interface SeenCheckpoint {
  seen: SeenEntry[];
  pending?: PendingEntry[];
  updatedAt: string;
}

export const DEFAULT_CACHE_DAYS = 5;
const DAY_MS = 86_400_000;
const MAX_ENTRIES = 2_000;

export function cacheWindowMs(cacheDays: string | undefined): number {
  const days = Number.parseFloat((cacheDays ?? '').trim());
  return (Number.isFinite(days) && days > 0 ? days : DEFAULT_CACHE_DAYS) * DAY_MS;
}

export function readSeenEntries(raw: unknown, nowIso: string): SeenEntry[] {
  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as Record<string, unknown>;
  const source = Array.isArray(obj.seen) ? obj.seen : Array.isArray(obj.lastLinks) ? obj.lastLinks : [];

  const entries: SeenEntry[] = [];
  for (const item of source) {
    if (typeof item === 'string') {
      entries.push({ link: item, seenAt: nowIso });
    } else if (item && typeof (item as SeenEntry).link === 'string') {
      const e = item as SeenEntry;
      entries.push({ link: e.link, seenAt: typeof e.seenAt === 'string' ? e.seenAt : nowIso });
    }
  }
  return entries;
}

export function dedupeLinks(
  current: string[],
  prev: SeenEntry[],
  nowIso: string,
  windowMs: number,
): { fresh: string[]; entries: SeenEntry[] } {
  const now = Date.parse(nowIso);
  const live = prev.filter((e) => now - Date.parse(e.seenAt) <= windowMs);
  const byLink = new Map(live.map((e) => [e.link, e]));

  const fresh: string[] = [];
  for (const link of current) {
    const key = link.trim();
    if (!key) continue;
    const existing = byLink.get(key);
    if (existing) {
      existing.seenAt = nowIso;
    } else {
      const entry: SeenEntry = { link: key, seenAt: nowIso };
      byLink.set(key, entry);
      live.push(entry);
      fresh.push(key);
    }
  }

  const entries = live.length > MAX_ENTRIES
    ? [...live].sort((a, b) => Date.parse(b.seenAt) - Date.parse(a.seenAt)).slice(0, MAX_ENTRIES)
    : live;
  return { fresh, entries };
}

export interface PendingEntry {
  link: string;
  handedAt: string;
  attempts: number;
  boot: string;
  released?: boolean;
}

export const MAX_SEEN_ATTEMPTS = 3;
const PENDING_LEASE_MS = 12 * 3_600_000;
const BOOT_ID = randomUUID();

const fileLocks = new WeakMap<CheckpointStore<SeenCheckpoint>, Map<string, Mutex>>();

function lockFor(store: CheckpointStore<SeenCheckpoint>, stepId: string): Mutex {
  let byStep = fileLocks.get(store);
  if (!byStep) fileLocks.set(store, byStep = new Map());
  let lock = byStep.get(stepId);
  if (!lock) byStep.set(stepId, lock = new Mutex());
  return lock;
}

function readPending(raw: unknown): PendingEntry[] {
  const list = raw && typeof raw === 'object' ? (raw as { pending?: unknown }).pending : undefined;
  if (!Array.isArray(list)) return [];
  return list.filter((e): e is PendingEntry =>
    !!e && typeof e.link === 'string' && typeof e.handedAt === 'string' && typeof e.boot === 'string');
}

function inFlight(entry: PendingEntry, now: number): boolean {
  return !entry.released && entry.boot === BOOT_ID && now - Date.parse(entry.handedAt) <= PENDING_LEASE_MS;
}

interface SeenState {
  seen: Map<string, SeenEntry>;
  pending: Map<string, PendingEntry>;
}

function liveState(raw: unknown, nowIso: string, windowMs: number): SeenState {
  const now = Date.parse(nowIso);
  const live = (at: string): boolean => now - Date.parse(at) <= windowMs;
  return {
    seen: new Map(readSeenEntries(raw, nowIso).filter((e) => live(e.seenAt)).map((e) => [e.link, e])),
    pending: new Map(readPending(raw).filter((e) => live(e.handedAt)).map((e) => [e.link, e])),
  };
}

function toCheckpoint(state: SeenState, nowIso: string): SeenCheckpoint {
  const seen = [...state.seen.values()];
  const kept = seen.length > MAX_ENTRIES
    ? seen.sort((a, b) => Date.parse(b.seenAt) - Date.parse(a.seenAt)).slice(0, MAX_ENTRIES)
    : seen;
  const pending = [...state.pending.values()];
  return { seen: kept, ...(pending.length > 0 ? { pending } : {}), updatedAt: nowIso };
}

export interface SeenCommit {
  observed: string[];
  handed: string[];
  deferred?: string[];
  linkOf?: ReadonlyMap<string, string>;
}

export interface SeenSession {
  isFirstRun: boolean;
  lapsed: boolean;
  isKnown: (key: string) => boolean;
  freshOf: (keys: string[]) => string[];
  commit: (change: SeenCommit) => Promise<void>;
}

export async function openSeenCache(store: CheckpointStore<SeenCheckpoint>, stepId: string): Promise<SeenSession> {
  const checkpoint = await store.load(stepId);
  const nowIso = new Date().toISOString();
  const now = Date.parse(nowIso);
  const windowMs = cacheWindowMs(undefined);
  const state = liveState(checkpoint, nowIso, windowMs);
  const isKnown = (key: string): boolean => {
    const k = key.trim();
    if (state.seen.has(k)) return true;
    const pending = state.pending.get(k);
    return !!pending && inFlight(pending, now);
  };
  return {
    isFirstRun: checkpoint === null,
    lapsed: checkpoint !== null && state.seen.size === 0 && state.pending.size === 0,
    isKnown,
    freshOf: (keys) => [...new Set(keys.map((k) => k.trim()).filter(Boolean))].filter((k) => !isKnown(k)),
    commit: (change) => commitSeen(store, stepId, change),
  };
}

async function commitSeen(store: CheckpointStore<SeenCheckpoint>, stepId: string, change: SeenCommit): Promise<void> {
  const ledger = currentSeenLedger();
  const handed = [...new Set(change.handed.map((k) => k.trim()).filter(Boolean))];
  await lockFor(store, stepId).runExclusive(async () => {
    const nowIso = new Date().toISOString();
    const now = Date.parse(nowIso);
    const state = liveState(await store.load(stepId), nowIso, cacheWindowMs(undefined));
    const held = new Set([...handed, ...(change.deferred ?? []).map((k) => k.trim())]);
    for (const raw of change.observed) {
      const key = raw.trim();
      if (!key || held.has(key)) continue;
      const pending = state.pending.get(key);
      if (pending && inFlight(pending, now)) continue;
      state.pending.delete(key);
      state.seen.set(key, { link: key, seenAt: nowIso });
    }
    for (const key of handed) {
      if (!ledger) {
        state.pending.delete(key);
        state.seen.set(key, { link: key, seenAt: nowIso });
        continue;
      }
      state.seen.delete(key);
      const attempts = state.pending.get(key)?.attempts ?? 0;
      state.pending.set(key, { link: key, handedAt: nowIso, attempts, boot: BOOT_ID });
    }
    await store.save(stepId, toCheckpoint(state, nowIso));
  });
  if (!ledger) return;
  const keysOf = new Map<string, string[]>();
  for (const key of handed) {
    const link = change.linkOf?.get(key)?.trim() || key;
    keysOf.set(link, [...(keysOf.get(link) ?? []), key]);
  }
  ledger.register([...keysOf.keys()], (outcomes) => settleSeen(store, stepId, new Map(
    [...outcomes].flatMap(([link, outcome]) => (keysOf.get(link) ?? [link]).map((key) => [key, outcome] as const)),
  )));
}

export async function settleSeen(
  store: CheckpointStore<SeenCheckpoint>,
  stepId: string,
  outcomes: Map<string, SeenOutcome>,
): Promise<void> {
  await lockFor(store, stepId).runExclusive(async () => {
    const nowIso = new Date().toISOString();
    const state = liveState(await store.load(stepId), nowIso, cacheWindowMs(undefined));
    for (const [link, outcome] of outcomes) {
      const pending = state.pending.get(link);
      if (!pending) continue;
      const attempts = pending.attempts + (outcome === 'failed' ? 1 : 0);
      if (outcome === 'ack' || attempts >= MAX_SEEN_ATTEMPTS) {
        if (outcome !== 'ack') sendLog(`⚠️ [Flow] Seen cache: gave up on ${link} after ${attempts} failed run(s) — marked seen`);
        state.pending.delete(link);
        state.seen.set(link, { link, seenAt: nowIso });
        continue;
      }
      if (outcome === 'failed') sendLog(`↩️ [Flow] Seen cache: ${link} failed (attempt ${attempts}/${MAX_SEEN_ATTEMPTS}) — retried next run`);
      state.pending.set(link, { ...pending, attempts, released: true });
    }
    await store.save(stepId, toCheckpoint(state, nowIso));
  });
}
