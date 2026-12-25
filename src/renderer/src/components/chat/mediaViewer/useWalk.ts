import { useLayoutEffect, useRef, type RefObject, type TouchEvent } from 'react';
import { SHEET_CURVE } from '../../sheetPlace';
import { EDGE_PX } from '../../../utils/edgeBack';
import { prefersReducedMotion } from '../../../utils/motion';
import { isIosWebClient } from '../../../utils/webClient';
import type { Point } from './viewerMath';

export const SWIPE_PX = 48;
const LOCK_PX = 8;
const WALK_MS = 300;
const RESISTANCE = 0.3;

interface Walk {
  walk: (step: -1 | 1) => void;
  onTouchStart: (event: TouchEvent) => void;
  onTouchMove: (event: TouchEvent) => void;
  onTouchEnd: (event: TouchEvent) => void;
  onTouchCancel: () => void;
}

interface Options {
  row: RefObject<HTMLElement | null>;
  index: number;
  count: number;
  slides: boolean;
  leaving: boolean;
  held: boolean;
  go: (step: -1 | 1) => void;
  onMoved: () => void;
}

export function useWalk({ row, index, count, slides, leaving, held, go, onMoved }: Options): Walk {
  const touch = useRef<{ from: Point; right: number; sideways: boolean } | null>(null);
  const sliding = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    touch.current = null;
    sliding.current?.cancel();
    sliding.current = null;
    if (row.current) row.current.style.translate = '';
  }, [index, row]);
  useLayoutEffect(() => {
    const stay = (): void => {
      touch.current = null;
      if (sliding.current) sliding.current.onfinish = null;
    };
    if (leaving) stay();
    return stay;
  }, [leaving]);

  const there = (step: number): boolean => index + step >= 0 && index + step < count;

  const slide = (step: -1 | 0 | 1, from: number): void => {
    const box = row.current;
    if (!box || !slides || prefersReducedMotion() || typeof box.animate !== 'function') {
      if (box) box.style.translate = '';
      if (step !== 0) go(step);
      return;
    }
    const to = `${-step * box.clientWidth}px 0`;
    box.style.translate = to;
    const animation = box.animate({ translate: [`${from}px 0`, to] }, { duration: WALK_MS, easing: SHEET_CURVE });
    sliding.current = animation;
    animation.onfinish = () => {
      if (sliding.current !== animation) return;
      sliding.current = null;
      if (step !== 0) go(step);
    };
  };

  return {
    walk: (step) => {
      if (there(step) && !sliding.current && !leaving) slide(step, 0);
    },
    onTouchStart: (event) => {
      const before = touch.current;
      if (before?.sideways) slide(0, before.right);
      const finger = event.touches[0];
      const leaves = isIosWebClient() && finger.clientX <= EDGE_PX;
      touch.current = event.touches.length === 1 && !held && !leaves && !leaving && !sliding.current ? { from: { x: finger.clientX, y: finger.clientY }, right: 0, sideways: false } : null;
    },
    onTouchMove: (event) => {
      const now = touch.current;
      if (!now) return;
      if (event.touches.length > 1 || (window.visualViewport?.scale ?? 1) > 1.01) {
        touch.current = null;
        if (now.sideways) slide(0, now.right);
        return;
      }
      const right = event.touches[0].clientX - now.from.x;
      if (!now.sideways) {
        const down = Math.abs(event.touches[0].clientY - now.from.y);
        if (Math.max(Math.abs(right), down) < LOCK_PX) return;
        if (Math.abs(right) < down) { touch.current = null; return; }
        now.sideways = true;
      }
      onMoved();
      now.right = there(right > 0 ? -1 : 1) ? right : right * RESISTANCE;
      if (slides && row.current) row.current.style.translate = `${now.right}px 0`;
    },
    onTouchEnd: () => {
      const now = touch.current;
      touch.current = null;
      if (!now?.sideways) return;
      const step = now.right > 0 ? -1 : 1;
      slide(Math.abs(now.right) >= SWIPE_PX && there(step) ? step : 0, now.right);
    },
    onTouchCancel: () => {
      const now = touch.current;
      touch.current = null;
      if (now?.sideways) slide(0, now.right);
    },
  };
}
