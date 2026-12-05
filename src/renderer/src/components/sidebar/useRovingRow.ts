import { useCallback, useState } from 'react';
import type React from 'react';

export function pickTabKey(keys: readonly string[], last: string | null, preferred: string | null): string | null {
  if (last !== null && keys.includes(last)) return last;
  if (preferred !== null && keys.includes(preferred)) return preferred;
  return keys[0] ?? null;
}

const FOCUS_ATTEMPTS = 4;

export function focusRowWhenDrawn(find: (key: string) => HTMLElement | null | undefined, key: string): void {
  let attempts = 0;
  const tryFocus = (): void => {
    const node = find(key);
    if (node) {
      node.focus();
      return;
    }
    attempts += 1;
    if (attempts < FOCUS_ATTEMPTS) window.requestAnimationFrame(tryFocus);
  };
  window.requestAnimationFrame(tryFocus);
}

interface RovingRow {
  tabKey: string | null;
  onFocus: (e: React.FocusEvent<HTMLElement>) => void;
}

export function useRovingRow(
  keys: readonly string[],
  preferred: string | null,
  keyOf: (node: Element) => string | null,
): RovingRow {
  const [last, setLast] = useState<string | null>(null);
  const onFocus = useCallback((e: React.FocusEvent<HTMLElement>) => {
    const key = keyOf(e.target);
    if (key !== null) setLast((current) => (current === key ? current : key));
  }, [keyOf]);
  return { tabKey: pickTabKey(keys, last, preferred), onFocus };
}
