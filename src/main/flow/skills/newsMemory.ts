import { createHash } from 'node:crypto';
import type { CheckpointStore } from '../checkpoint';
import { BOOT_ID, MAX_SEEN_ATTEMPTS } from '../seenCache';
import { currentSeenLedger } from '../seenLedger';

function failuresOf(memory: unknown, news: string): number {
  const { attempts, attemptsFor } = (memory && typeof memory === 'object' ? memory : {}) as { attempts?: unknown; attemptsFor?: unknown };
  return typeof attempts === 'number' && attemptsFor === news ? attempts : 0;
}

interface Untold {
  boot: string;
  before: unknown;
}

function untoldOf(memory: unknown): Untold | null {
  const untold = memory && typeof memory === 'object' ? (memory as { untold?: unknown }).untold : undefined;
  return untold && typeof untold === 'object' && typeof (untold as Untold).boot === 'string' ? untold as Untold : null;
}

export async function loadNewsMemory<T>(store: CheckpointStore<T>, stepId: string): Promise<T | null> {
  const saved = await store.load(stepId);
  const untold = untoldOf(saved);
  if (!untold) return saved;
  if (untold.boot !== BOOT_ID) return (untold.before ?? null) as T | null;
  const { untold: _marker, ...known } = saved as T & { untold: unknown };
  return known as T;
}

export async function saveNewsMemory<T>(
  store: CheckpointStore<T>,
  stepId: string,
  before: unknown,
  next: T & object,
  { news, untilFinished = false }: { news: string; untilFinished?: boolean },
): Promise<void> {
  const ledger = news ? currentSeenLedger() : undefined;
  if (!ledger) {
    await store.save(stepId, next);
    return;
  }
  const untold: Untold = { boot: BOOT_ID, before: before ?? null };
  const waiting = { ...next, untold };
  await store.save(stepId, waiting);
  const attemptsFor = createHash('sha256').update(news).digest('hex').slice(0, 16);
  const key = `news:${stepId}`;
  ledger.register([key], async (outcomes) => {
    const outcome = outcomes.get(key);
    const attempts = failuresOf(before, attemptsFor) + (outcome === 'failed' ? 1 : 0);
    if (JSON.stringify(await store.load(stepId)) !== JSON.stringify(waiting)) return;
    if (outcome === 'ack' || attempts >= MAX_SEEN_ATTEMPTS) await store.save(stepId, next);
    else await store.save(stepId, { ...(before && typeof before === 'object' ? before : {}), attempts, attemptsFor } as T);
  }, { untilFinished });
}
