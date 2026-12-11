import { AsyncLocalStorage } from 'node:async_hooks';
import { FlowAbortError } from './runtime';

const stops = new AsyncLocalStorage<AbortSignal>();

export function withStopSignal<T>(signal: AbortSignal | undefined, fn: () => T): T {
  return signal ? stops.run(signal, fn) : fn();
}

export function stopSignal(): AbortSignal | undefined {
  return stops.getStore();
}

export function throwIfStopped(): void {
  if (stops.getStore()?.aborted) throw new FlowAbortError();
}
