import { useEffect, useRef, type RefObject } from 'react';
import { followSideSwipe, opensAfter } from '../utils/sideSwipe';

export function usePageSwipe(frame: RefObject<HTMLElement | null>, page: string | null, onBack: () => void): void {
  const back = useRef(onBack);
  useEffect(() => { back.current = onBack; });

  useEffect(() => {
    const box = frame.current;
    if (!box || page === null) return undefined;
    let turn = 0;
    let moved = false;
    const parts = (): HTMLElement[] => [...box.children] as HTMLElement[];
    const place = (away: number): void => {
      for (const part of parts()) part.style.setProperty('--page-away', String(away));
    };
    const rest = (): void => {
      turn += 1;
      if (!moved) return;
      moved = false;
      box.setAttribute('data-page-dragging', '');
      box.removeAttribute('data-page-settling');
      for (const part of parts()) part.style.removeProperty('--page-away');
      void box.offsetWidth;
      box.removeAttribute('data-page-dragging');
    };
    let from: number | null = null;
    const standing = (): number => {
      const front = parts().at(-1);
      return front?.getAnimations?.().length ? (front.getBoundingClientRect().left - box.getBoundingClientRect().left) / (box.offsetWidth || 1) : 0;
    };
    const awayAfter = (px: number): number => {
      from ??= standing();
      return Math.min(1, Math.max(0, from + px / (box.offsetWidth || 1)));
    };
    const stop = followSideSwipe(box, {
      wants: (toRight) => toRight,
      onFollow: (px) => {
        from ??= standing();
        turn += 1;
        moved = true;
        box.removeAttribute('data-page-settling');
        box.setAttribute('data-page-dragging', '');
        place(awayAfter(px));
      },
      onLetGo: (px, speed) => {
        const goes = speed !== null && opensAfter(awayAfter(px), speed);
        from = null;
        const mine = turn;
        box.setAttribute('data-page-settling', '');
        box.removeAttribute('data-page-dragging');
        place(goes ? 1 : 0);
        const moving = parts().flatMap((part) => part.getAnimations());
        void Promise.allSettled(moving.map(({ finished }) => finished)).then(() => {
          if (turn !== mine) return;
          if (goes) back.current();
          else rest();
        });
      },
    });
    return () => {
      stop();
      rest();
    };
  }, [frame, page]);
}
