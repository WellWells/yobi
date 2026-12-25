import { AsyncLocalStorage } from 'node:async_hooks';

const scope = new AsyncLocalStorage<Set<string>>();

const HIDDEN_MIN = 6;
const CUTS = [120, 80];
const LINES_MAX = 500;

export function withClipboardHidden<T>(fn: () => T): T {
  return scope.run(new Set(), fn);
}

export function hideClipboardText(text: string): void {
  const hidden = scope.getStore();
  if (!hidden) return;
  for (const part of [text, ...text.split(/\r?\n/).slice(0, LINES_MAX)].map((value) => value.trim())) {
    for (const piece of [part, ...CUTS.map((cut) => part.slice(0, cut).trim())]) {
      if (piece.length >= HIDDEN_MIN) hidden.add(piece);
    }
  }
}

export function withoutClipboard(text: string): string {
  const hidden = scope.getStore();
  if (!hidden?.size) return text;
  return [...hidden].sort((a, b) => b.length - a.length).reduce((rest, piece) => rest.replaceAll(piece, () => '[clipboard]'), text);
}

export function eventWithoutClipboard<T>(value: T): T {
  if (!scope.getStore()?.size) return value;
  const clean = (inner: unknown): unknown => {
    if (typeof inner === 'string') return withoutClipboard(inner);
    if (Array.isArray(inner)) return inner.map(clean);
    if (!inner || typeof inner !== 'object' || Object.getPrototypeOf(inner) !== Object.prototype) return inner;
    return Object.fromEntries(Object.entries(inner).map(([key, entry]) => [key, clean(entry)]));
  };
  return clean(value) as T;
}
