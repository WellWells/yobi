import type React from 'react';
import { useEffect, useRef } from 'react';

export type InsertIntoField = (text: string) => void;

export type TextMenuExtra = (insert: InsertIntoField, close: () => void) => React.ReactNode;

interface ExtraEntry {
  root: React.RefObject<HTMLElement | null>;
  render: React.RefObject<TextMenuExtra>;
}

const entries = new Set<ExtraEntry>();

export function textMenuExtraFor(field: Element): TextMenuExtra | null {
  let best: { root: HTMLElement; render: TextMenuExtra } | null = null;
  for (const entry of entries) {
    const root = entry.root.current;
    if (!root || !root.contains(field)) continue;
    if (!best || best.root.contains(root)) best = { root, render: entry.render.current };
  }
  return best?.render ?? null;
}

export function useTextMenuExtra(root: React.RefObject<HTMLElement | null>, render: TextMenuExtra): void {
  const renderRef = useRef(render);
  renderRef.current = render;
  useEffect(() => {
    const entry: ExtraEntry = { root, render: renderRef };
    entries.add(entry);
    return () => { entries.delete(entry); };
  }, [root]);
}
