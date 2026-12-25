import { useEffect, useRef, type RefObject } from 'react';
import { followSideSwipe, opensAfter } from '../utils/sideSwipe';

interface Options {
  enabled: boolean;
  opened: boolean;
  onOpen: () => void;
  onClose: () => void;
}

export function useDrawerSwipe(frame: RefObject<HTMLElement | null>, drawer: RefObject<HTMLElement | null>, { enabled, opened, onOpen, onClose }: Options): void {
  const now = useRef({ opened, onOpen, onClose });
  useEffect(() => { now.current = { opened, onOpen, onClose }; });
  useEffect(() => { frame.current?.style.removeProperty('--drawer-shown'); }, [frame, opened]);

  useEffect(() => {
    const box = frame.current;
    if (!box || !enabled) return undefined;
    let from: number | null = null;
    const standing = (): number => {
      const panel = drawer.current;
      if (!panel?.getAnimations?.().length) return now.current.opened ? 1 : 0;
      return 1 + (panel.getBoundingClientRect().left - box.getBoundingClientRect().left) / (panel.offsetWidth || 1);
    };
    const shownAfter = (px: number): number => {
      from ??= standing();
      return Math.min(1, Math.max(0, from + px / (drawer.current?.offsetWidth || 1)));
    };
    return followSideSwipe(box, {
      wants: (toRight) => toRight !== now.current.opened,
      onFollow: (px) => {
        from ??= standing();
        box.setAttribute('data-drawer-dragging', '');
        box.style.setProperty('--drawer-shown', String(shownAfter(px)));
      },
      onLetGo: (px, speed) => {
        const open = speed === null ? now.current.opened : opensAfter(shownAfter(px), speed);
        from = null;
        box.removeAttribute('data-drawer-dragging');
        if (open === now.current.opened) {
          box.style.removeProperty('--drawer-shown');
          return;
        }
        box.style.setProperty('--drawer-shown', open ? '1' : '0');
        if (open) now.current.onOpen();
        else now.current.onClose();
      },
    });
  }, [frame, drawer, enabled]);
}
