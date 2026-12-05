import { useEffect, useMemo } from 'react';
import type React from 'react';

export const DRAG_SCROLL_THRESHOLD_PX = 4;

export function createDragScroll(threshold: number = DRAG_SCROLL_THRESHOLD_PX) {
  let pointerId = -1;
  let startX = 0;
  let startLeft = 0;
  let dragged = false;
  let clickGuard = false;

  return {
    begin(id: number, clientX: number, scrollLeft: number): void {
      pointerId = id;
      startX = clientX;
      startLeft = scrollLeft;
      dragged = false;
      clickGuard = false;
    },

    move(id: number, clientX: number): number | null {
      if (id !== pointerId) return null;
      const dx = clientX - startX;
      if (!dragged && Math.abs(dx) < threshold) return null;
      dragged = true;
      return startLeft - dx;
    },

    end(id: number): boolean {
      if (id !== pointerId) return false;
      pointerId = -1;
      clickGuard = dragged;
      dragged = false;
      return clickGuard;
    },

    swallowClick(): boolean {
      if (!clickGuard) return false;
      clickGuard = false;
      return true;
    },

    clearClickGuard(): void {
      clickGuard = false;
    },
  };
}

const WHEEL_LINE_PX = 40;

export function sidewaysWheelDelta(
  rail: { scrollWidth: number; clientWidth: number },
  deltaX: number,
  deltaY: number,
  deltaMode: number,
): number | null {
  if (rail.scrollWidth <= rail.clientWidth) return null;
  if (Math.abs(deltaY) <= Math.abs(deltaX)) return null;
  return deltaY * (deltaMode === 1 ? WHEEL_LINE_PX : 1);
}

export function useWheelScrollsSideways(ref: React.RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const rail = ref.current;
    if (!rail) return undefined;
    const onWheel = (e: WheelEvent): void => {
      if (e.ctrlKey) return;
      const delta = sidewaysWheelDelta(rail, e.deltaX, e.deltaY, e.deltaMode);
      if (delta === null) return;
      e.preventDefault();
      rail.scrollLeft += delta;
    };
    rail.addEventListener('wheel', onWheel, { passive: false });
    return () => rail.removeEventListener('wheel', onWheel);
  }, [ref]);
}

export interface DragScrollHandlers {
  onPointerDown: React.PointerEventHandler<HTMLDivElement>;
  onPointerMove: React.PointerEventHandler<HTMLDivElement>;
  onPointerUp: React.PointerEventHandler<HTMLDivElement>;
  onPointerCancel: React.PointerEventHandler<HTMLDivElement>;
  onClickCapture: React.MouseEventHandler<HTMLDivElement>;
}

export function useDragScroll(): DragScrollHandlers {
  const drag = useMemo(() => createDragScroll(), []);

  return useMemo(() => ({
    onPointerDown: (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      const rail = e.currentTarget;
      if (rail.scrollWidth <= rail.clientWidth) return;
      drag.begin(e.pointerId, e.clientX, rail.scrollLeft);
    },

    onPointerMove: (e) => {
      const next = drag.move(e.pointerId, e.clientX);
      if (next === null) return;
      const rail = e.currentTarget;
      if (!rail.hasPointerCapture(e.pointerId)) rail.setPointerCapture(e.pointerId);
      rail.scrollLeft = next;
    },

    onPointerUp: (e) => {
      const rail = e.currentTarget;
      if (rail.hasPointerCapture(e.pointerId)) rail.releasePointerCapture(e.pointerId);
      if (!drag.end(e.pointerId)) return;
      requestAnimationFrame(() => drag.clearClickGuard());
    },

    onPointerCancel: (e) => {
      drag.end(e.pointerId);
      drag.clearClickGuard();
    },

    onClickCapture: (e) => {
      if (!drag.swallowClick()) return;
      e.preventDefault();
      e.stopPropagation();
    },
  }), [drag]);
}
