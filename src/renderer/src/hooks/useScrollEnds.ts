import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { scrollBehavior } from '../utils/motion';

const PAGE_FRACTION = 0.8;

export interface ScrollEnds {
  back: boolean;
  forward: boolean;
}

export interface ScrollEndsHandle<T extends HTMLElement> {
  ref: RefObject<T | null>;
  ends: ScrollEnds;
  measure: () => void;
  page: (direction: 1 | -1) => void;
}

export function useScrollEnds<T extends HTMLElement>(): ScrollEndsHandle<T> {
  const ref = useRef<T>(null);
  const [ends, setEnds] = useState<ScrollEnds>({ back: false, forward: false });

  const measure = useCallback(() => {
    const row = ref.current;
    if (!row) return;
    const back = row.scrollLeft > 1;
    const forward = row.scrollLeft + row.clientWidth < row.scrollWidth - 1;
    setEnds((prev) => (prev.back === back && prev.forward === forward ? prev : { back, forward }));
  }, []);

  useEffect(() => {
    const row = ref.current;
    if (!row) return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [measure]);

  useLayoutEffect(measure);

  const page = useCallback((direction: 1 | -1) => {
    const row = ref.current;
    row?.scrollBy({ left: direction * row.clientWidth * PAGE_FRACTION, behavior: scrollBehavior() });
  }, []);

  return { ref, ends, measure, page };
}
