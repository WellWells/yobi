import { AsyncLocalStorage } from 'node:async_hooks';

const scope = new AsyncLocalStorage<string>();

export function withLogTag<T>(tag: string, fn: () => T): T {
  const parent = scope.getStore();
  return scope.run(parent ? `${parent} ▸ ${tag}` : tag, fn);
}

export function currentLogTag(): string | undefined {
  return scope.getStore();
}

export function runLogTag(runId: string): string {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(runId) ? runId.slice(0, 8) : runId;
}
