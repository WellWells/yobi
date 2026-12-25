import { useLayoutEffect, useState, type RefObject } from 'react';

function takenBy(row: HTMLElement): number {
  const controls = Array.from(row.children, (child) => (child as HTMLElement).offsetWidth);
  const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 0;
  return controls.reduce((sum, width) => sum + width, 0) + gap * Math.max(0, controls.length - 1);
}

export function useRowWordsFit(row: RefObject<HTMLElement | null>, width: number, words: string): boolean {
  const [tooWide, setTooWide] = useState({ words: '', needs: 0 });
  const fit = tooWide.words !== words || width >= tooWide.needs;
  useLayoutEffect(() => {
    if (!fit || width <= 0 || !row.current) return;
    const needs = takenBy(row.current);
    if (needs > width) setTooWide({ words, needs });
  }, [row, fit, width, words]);
  return fit;
}
