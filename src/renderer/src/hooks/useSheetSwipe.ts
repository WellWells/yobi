import { useEffect, useRef, type RefObject, type TouchEvent } from 'react';
import { darken, SHEET_OUT_MS, stayGone, stopLeaving, whenGone } from '../components/sheetPlace';
import { followSideSwipe, opensAfter } from '../utils/sideSwipe';

const FAR_PX = 110;
const FLICK = 0.5;
const UNDER = 25;
const GONE_MS = SHEET_OUT_MS + 100;
const SETTLE = { duration: 300, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' } as const;

type Axis = 'down' | 'right';

function at(axis: Axis, px: number): string {
  return axis === 'down' ? `0 ${px}px` : `${px}px 0`;
}

function dialogOf(header: RefObject<HTMLElement | null>): HTMLElement | null {
  return header.current?.closest<HTMLElement>('[role="dialog"]') ?? null;
}

function goBack(box: HTMLElement, axis: Axis, px: number): Animation | null {
  box.style.translate = '';
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  darken(box, 0, still ? undefined : SETTLE);
  if (still) return null;
  return box.animate({ translate: [at(axis, px), '0 0'] }, SETTLE);
}

function leave(box: HTMLElement, axis: Axis, px: number, onClose: () => void): void {
  onClose();
  whenGone(box, GONE_MS, () => {
    if (box.isConnected && box.checkVisibility()) { goBack(box, axis, px); return; }
    stayGone(box);
  });
}

interface SheetSwipe {
  onTouchStart: (event: TouchEvent) => void;
  onTouchMove: (event: TouchEvent) => void;
  onTouchEnd: (event: TouchEvent) => void;
  onTouchCancel: () => void;
}

export function useSheetPull(header: RefObject<HTMLElement | null>, onClose: () => void): SheetSwipe {
  const from = useRef<{ y: number; at: number } | null>(null);
  const down = useRef(0);
  const rest = useRef<Animation | null>(null);
  const settle = (close: boolean): void => {
    const px = down.current;
    const box = dialogOf(header);
    if (!from.current) return;
    from.current = null;
    if (!box || px === 0) return;
    if (close) leave(box, 'down', px, onClose);
    else rest.current = goBack(box, 'down', px);
  };
  return {
    onTouchStart: (event) => {
      if (event.touches.length > 1) return;
      from.current = { y: event.touches[0].clientY, at: event.timeStamp };
      down.current = 0;
    },
    onTouchMove: (event) => {
      if (!from.current) return;
      const px = Math.max(0, event.touches[0].clientY - from.current.y);
      down.current = px;
      rest.current?.cancel();
      const box = dialogOf(header);
      if (!box) return;
      stopLeaving(box);
      box.style.translate = px > 0 ? at('down', px) : '';
      darken(box, px / (box.offsetHeight || 1));
    },
    onTouchEnd: (event) => settle(down.current > FAR_PX || (down.current > 24 && down.current / Math.max(1, event.timeStamp - (from.current?.at ?? 0)) > FLICK)),
    onTouchCancel: () => settle(false),
  };
}

export function useBackSwipe(header: RefObject<HTMLElement | null>, moves: 'sheet' | 'page' | null, onBack: () => void): void {
  const back = useRef(onBack);
  useEffect(() => { back.current = onBack; });
  useEffect(() => {
    const dialog = dialogOf(header);
    const box = moves === 'page' ? header.current?.nextElementSibling : dialog;
    if (!dialog || !moves || !(box instanceof HTMLElement)) return undefined;
    let rest: Animation | null = null;
    const front = (): HTMLElement => [...box.querySelectorAll<HTMLElement>(':scope > [data-sheet-page]:not([data-away], [data-leaving])')].at(-1) ?? box;
    const under = (): HTMLElement[] => [...box.querySelectorAll<HTMLElement>(':scope > [data-away]')];
    let page = box;
    let drawn = 0;
    const stop = followSideSwipe(box, {
      wants: (toRight) => toRight,
      onFollow: (px) => {
        rest?.cancel();
        stopLeaving(box);
        page = moves === 'page' ? front() : box;
        const right = Math.max(0, px);
        drawn = right;
        page.style.translate = at('right', right);
        if (page === box) return;
        box.dataset.pageDragging = '';
        for (const lower of under()) lower.style.translate = `${(right / (box.offsetWidth || 1) - 1) * UNDER}% 0`;
      },
      onLetGo: (px, speed) => {
        const right = Math.max(0, px);
        const there = (): void => {
          delete box.dataset.pageDragging;
          for (const lower of under()) lower.style.translate = '';
        };
        if (speed === null || !opensAfter(right / (box.offsetWidth || 1), speed)) {
          rest = goBack(page, 'right', drawn);
          for (const lower of under()) {
            const was = lower.style.translate;
            lower.style.translate = `${-UNDER}% 0`;
            if (rest) lower.animate({ translate: [was, `${-UNDER}% 0`] }, SETTLE);
          }
          if (rest) rest.onfinish = there;
          else there();
          return;
        }
        if (moves === 'sheet') { leave(box, 'right', drawn, () => back.current()); return; }
        there();
        back.current();
        requestAnimationFrame(() => { page.style.translate = ''; });
      },
    });
    return stop;
  }, [header, moves]);
}
