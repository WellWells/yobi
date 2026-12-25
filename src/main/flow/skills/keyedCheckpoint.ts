import type { CheckpointStore } from '../checkpoint';
import { Mutex } from '../lanes';

interface KeyedFile {
  items: Array<[string, unknown]>;
}

export const MAX_CHECKPOINT_KEYS = 1_000;

const locks = new Map<string, Mutex>();

function lockFor(stepId: string): Mutex {
  let lock = locks.get(stepId);
  if (!lock) locks.set(stepId, lock = new Mutex());
  return lock;
}

function readItems(raw: unknown): Map<string, unknown> {
  const items = raw && typeof raw === 'object' ? (raw as Partial<KeyedFile>).items : undefined;
  if (!Array.isArray(items)) return new Map();
  return new Map(items.filter((item) => Array.isArray(item) && typeof item[0] === 'string'));
}

export function hasKeyedItems(raw: unknown): boolean {
  return readItems(raw).size > 0;
}

export function keyedStore(store: CheckpointStore<unknown>, key: string): CheckpointStore<unknown> {
  return {
    load: async (stepId) => readItems(await store.load(stepId)).get(key) ?? null,
    save: (stepId, checkpoint) => lockFor(stepId).runExclusive(async () => {
      const items = readItems(await store.load(stepId));
      items.delete(key);
      items.set(key, checkpoint);
      await store.save(stepId, { items: [...items].slice(-MAX_CHECKPOINT_KEYS) } satisfies KeyedFile);
    }),
  };
}
