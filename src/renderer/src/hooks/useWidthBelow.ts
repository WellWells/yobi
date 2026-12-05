import { useCallback, useRef, useState } from 'react';
import { useSystemTextScale } from '../styles/systemTextScale';

export function useWidthBelow<T extends HTMLElement = HTMLDivElement>(below: number): [(node: T | null) => void, boolean] {
  const scale = useSystemTextScale();
  const [narrow, setNarrow] = useState(false);
  const observerRef = useRef<ResizeObserver | null>(null);
  const ref = useCallback((node: T | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0;
      if (width > 0) setNarrow(width < below * scale);
    });
    observer.observe(node);
    observerRef.current = observer;
  }, [below, scale]);
  return [ref, narrow];
}
