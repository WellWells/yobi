import { AsyncLocalStorage } from 'node:async_hooks';

const current = new AsyncLocalStorage<AbortSignal>();

export function withCallStop<T>(stop: AbortSignal, call: () => Promise<T>): Promise<T> {
  return current.run(stop, call);
}

export function orCallStop(cancelled: AbortSignal): AbortSignal {
  const stop = current.getStore();
  return stop ? AbortSignal.any([cancelled, stop]) : cancelled;
}
