type Listener = () => void;

const listeners = new Set<Listener>();

export function onLineReaderSwitched(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function lineReaderSwitched(): void {
  for (const listener of listeners) listener();
}

const renameListeners = new Set<Listener>();

export function onLineAccountsRenamed(listener: Listener): () => void {
  renameListeners.add(listener);
  return () => renameListeners.delete(listener);
}

export function lineAccountsRenamed(): void {
  for (const listener of renameListeners) listener();
}
