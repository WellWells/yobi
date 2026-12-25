import { useEffect, useRef, type RefObject } from 'react';
import { keepsItsTouch } from '../utils/sideSwipe';

const LOCK_PX = 8;
const UPRIGHT = 1.2;
const FAR_PX = 48;
const FLICK = 0.3;

function isInScroller(target: EventTarget | null, page: HTMLElement): boolean {
  for (let box = target instanceof Element ? target : null; box && box !== page; box = box.parentElement) {
    if (box.scrollHeight - box.clientHeight > 1 && /^(?:auto|scroll)$/.test(getComputedStyle(box).overflowY)) return true;
  }
  return false;
}

export function useComposerSwipe(composer: RefObject<HTMLElement | null>, enabled: boolean, onFocusField: () => void): void {
  const focusField = useRef(onFocusField);
  useEffect(() => { focusField.current = onFocusField; });

  useEffect(() => {
    const page = composer.current?.closest<HTMLElement>('main');
    if (!page || !enabled) return undefined;
    let from: { x: number; y: number; at: number } | null = null;
    let following = false;
    const typedIn = (): HTMLElement | null => {
      const field = document.activeElement;
      return field instanceof HTMLTextAreaElement && composer.current?.contains(field) ? field : null;
    };

    const start = ({ touches, timeStamp }: TouchEvent): void => {
      following = false;
      from = touches.length > 1 || (window.visualViewport?.scale ?? 1) > 1.01
        ? null
        : { x: touches[0].clientX, y: touches[0].clientY, at: timeStamp };
    };
    const move = (event: TouchEvent): void => {
      if (!from) return;
      if (!following) {
        const down = event.touches[0].clientY - from.y;
        const aside = Math.abs(event.touches[0].clientX - from.x);
        if (Math.max(Math.abs(down), aside) < LOCK_PX) return;
        const wanted = down > 0 === Boolean(typedIn());
        if (!wanted || Math.abs(down) < aside * UPRIGHT || keepsItsTouch(event.target, page) || isInScroller(event.target, page)) {
          from = null;
          return;
        }
        following = true;
      }
      if (event.cancelable) event.preventDefault();
    };
    const end = (event: TouchEvent): void => {
      const began = from;
      from = null;
      if (!began || !following) return;
      const down = event.changedTouches[0].clientY - began.y;
      const meant = Math.abs(down) > FAR_PX || Math.abs(down) / Math.max(1, event.timeStamp - began.at) > FLICK;
      if (!meant) return;
      const field = typedIn();
      if (down > 0) field?.blur();
      else if (!field) focusField.current();
    };
    const cancel = (): void => { from = null; };

    page.addEventListener('touchstart', start, { passive: true });
    page.addEventListener('touchmove', move, { passive: false });
    page.addEventListener('touchend', end);
    page.addEventListener('touchcancel', cancel);
    return () => {
      page.removeEventListener('touchstart', start);
      page.removeEventListener('touchmove', move);
      page.removeEventListener('touchend', end);
      page.removeEventListener('touchcancel', cancel);
    };
  }, [composer, enabled]);
}
