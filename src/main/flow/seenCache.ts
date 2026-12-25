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
  readAt?: string;
}

export const DEFAULT_CACHE_DAYS = 5;
const DAY_MS = 86_400_000;
const MAX_ENTRIES = 2_000;
const MAX_WAITING = 200;
const MAX_CATCH_UP_MS = 14 * DAY_MS;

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
  source?: string;
  item?: unknown;
}

export interface KeptItem {
  source: string;
  item: unknown;
}

export const MAX_SEEN_ATTEMPTS = 3;
const PENDING_LEASE_MS = 12 * 3_600_000;
export const BOOT_ID = randomUUID();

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

function lastReadAt(raw: unknown): number {
  const saved = raw as Partial<SeenCheckpoint> | null;
  return Date.parse(saved?.readAt ?? saved?.updatedAt ?? '');
}

function liveState(raw: unknown, nowIso: string, windowMs: number): SeenState {
  const lastRead = lastReadAt(raw);
  const until = Number.isFinite(lastRead) ? lastRead : Date.parse(nowIso);
  const live = (at: string): boolean => until - Date.parse(at) <= windowMs;
  return {
    seen: new Map(readSeenEntries(raw, nowIso).filter((e) => live(e.seenAt)).map((e) => [e.link, e])),
    pending: new Map(readPending(raw).filter((e) => live(e.handedAt)).map((e) => [e.link, e])),
  };
}

function toCheckpoint(state: SeenState, nowIso: string, readAt: string): SeenCheckpoint {
  const seen = [...state.seen.values()];
  const kept = seen.length > MAX_ENTRIES
    ? seen.sort((a, b) => Date.parse(b.seenAt) - Date.parse(a.seenAt)).slice(0, MAX_ENTRIES)
    : seen;
  const pending = [...state.pending.values()];
  return { seen: kept, ...(pending.length > 0 ? { pending } : {}), updatedAt: nowIso, readAt };
}

export interface SeenCommit {
  observed: string[];
  handed: string[];
  deferred?: string[];
  unread?: string[];
  keep?: ReadonlyMap<string, KeptItem>;
  linkOf?: ReadonlyMap<string, string>;
}

export interface SeenSession {
  isFirstRun: boolean;
  lapsed: boolean;
  isKnown: (key: string) => boolean;
  freshOf: (keys: string[]) => string[];
  isWaiting: (key: string) => boolean;
  waiting: <T>(source: string) => Map<string, T>;
  newSince: number;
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
  const lastRead = lastReadAt(checkpoint);
  return {
    isWaiting: (key) => state.pending.has(key.trim()) && !isKnown(key),
    waiting: <T>(source: string) => new Map([...state.pending.values()]
      .filter((entry) => entry.source === source && entry.item !== undefined && !isKnown(entry.link))
      .map((entry) => [entry.link, entry.item as T])),
    newSince: Math.min(now - windowMs, Number.isFinite(lastRead) ? Math.max(lastRead, now - MAX_CATCH_UP_MS) : now),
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
    const deferred = [...new Set((change.deferred ?? []).map((k) => k.trim()).filter((k) => k && !handed.includes(k)))];
    const waits = deferred.slice(0, MAX_WAITING);
    if (waits.length < deferred.length) sendLog(`⚠️ [Flow] Seen cache: ${deferred.length} items are waiting — the oldest ${deferred.length - waits.length} given up on`);
    const held = new Set([...handed, ...waits]);
    for (const source of change.unread ?? []) {
      const known = state.seen.get(source);
      if (known) known.seenAt = nowIso;
      for (const entry of state.pending.values()) {
        if (entry.source === source && !inFlight(entry, now)) entry.handedAt = nowIso;
      }
    }
    for (const raw of [...change.observed, ...deferred]) {
      const key = raw.trim();
      if (!key || held.has(key)) continue;
      const pending = state.pending.get(key);
      if (pending && inFlight(pending, now)) continue;
      state.pending.delete(key);
      state.seen.set(key, { link: key, seenAt: nowIso });
    }
    for (const key of waits) {
      const before = state.pending.get(key);
      if (before && inFlight(before, now)) continue;
      state.pending.set(key, { link: key, handedAt: nowIso, attempts: before?.attempts ?? 0, boot: BOOT_ID, released: true, ...change.keep?.get(key) });
    }
    for (const key of handed) {
      if (!ledger) {
        state.pending.delete(key);
        state.seen.set(key, { link: key, seenAt: nowIso });
        continue;
      }
      state.seen.delete(key);
      const attempts = state.pending.get(key)?.attempts ?? 0;
      state.pending.set(key, { link: key, handedAt: nowIso, attempts, boot: BOOT_ID, ...change.keep?.get(key) });
    }
    await store.save(stepId, toCheckpoint(state, nowIso, nowIso));
  });
  if (!ledger) return;
  const keysOf = new Map<string, string[]>();
  for (const key of handed) {
    const link = change.linkOf?.get(key)?.trim() || key;
    keysOf.set(link, [...(keysOf.get(link) ?? []), key]);
  }
  ledger.register([...keysOf.keys()], (outcomes) => settleSeen(store, stepId, new Map(
    [...outcomes].flatMap(([link, outcome]) => (keysOf.get(link) ?? [link]).map((key) => [key, outcome] as const)),
  )), { stepId });
}

export async function settleSeen(
  store: CheckpointStore<SeenCheckpoint>,
  stepId: string,
  outcomes: Map<string, SeenOutcome>,
): Promise<void> {
  await lockFor(store, stepId).runExclusive(async () => {
    const nowIso = new Date().toISOString();
    const saved = await store.load(stepId);
    const state = liveState(saved, nowIso, cacheWindowMs(undefined));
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
    await store.save(stepId, toCheckpoint(state, nowIso, saved?.readAt ?? saved?.updatedAt ?? nowIso));
  });
}
