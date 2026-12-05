import { useCallback, useRef } from 'react';

export function useWhenShown<T extends HTMLElement = HTMLDivElement>(onShow: () => void): (node: T | null) => void {
  const latest = useRef(onShow);
  latest.current = onShow;
  const observerRef = useRef<IntersectionObserver | null>(null);
  return useCallback((node: T | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    let shown = false;
    const observer = new IntersectionObserver((entries) => {
      const now = entries.some((entry) => entry.isIntersecting);
      if (now && !shown) latest.current();
      shown = now;
    });
    observer.observe(node);
    observerRef.current = observer;
  }, []);
}
