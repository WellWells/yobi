import { currentWebCaller } from './webCaller';

const begun = new Map<string, Set<AbortController>>();

export function stopWithDevice(stop: AbortController): () => void {
  const keyId = currentWebCaller()?.keyId;
  if (keyId === undefined) return () => undefined;
  const work = begun.get(keyId) ?? new Set<AbortController>();
  begun.set(keyId, work.add(stop));
  return () => {
    work.delete(stop);
    if (work.size === 0 && begun.get(keyId) === work) begun.delete(keyId);
  };
}

export function stopDeviceWork(keyId: string): void {
  for (const stop of [...begun.get(keyId) ?? []]) stop.abort();
}
