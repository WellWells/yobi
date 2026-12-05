type Listener = (accountId: string) => void;

const listeners = new Set<Listener>();

export function onLineLoginEnded(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function lineLoginEnded(accountId: string): void {
  for (const listener of listeners) listener(accountId);
}
