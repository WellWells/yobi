type Listener = () => void;

const listeners = new Set<Listener>();

export function onLineReaderSwitched(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function lineReaderSwitched(): void {
  for (const listener of listeners) listener();
}
