import type React from 'react';
import { isComposingKey } from './imeKeys';

export type RovingOrientation = 'vertical' | 'horizontal';

const NEXT: Record<RovingOrientation, string> = { vertical: 'ArrowDown', horizontal: 'ArrowRight' };
const PREV: Record<RovingOrientation, string> = { vertical: 'ArrowUp', horizontal: 'ArrowLeft' };

export function rovingItems(container: HTMLElement, selector: string): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(selector))
    .filter((el) => el.getClientRects().length > 0 && !el.hasAttribute('disabled'));
}

export function rovingTarget(key: string, index: number, count: number, orientation: RovingOrientation): number | null {
  if (count === 0) return null;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (key === NEXT[orientation]) return index < 0 ? 0 : Math.min(count - 1, index + 1);
  if (key === PREV[orientation]) return index < 0 ? 0 : Math.max(0, index - 1);
  return null;
}

export function handleRovingKey(
  e: React.KeyboardEvent<HTMLElement>,
  selector: string,
  orientation: RovingOrientation,
): boolean {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || isComposingKey(e.nativeEvent)) return false;
  const items = rovingItems(e.currentTarget, selector);
  const current = items.findIndex((el) => el === document.activeElement || el.contains(document.activeElement));
  const target = rovingTarget(e.key, current, items.length, orientation);
  if (target === null) return false;
  e.preventDefault();
  items[target]?.focus();
  return true;
}
