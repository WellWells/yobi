import React, { useEffect, useRef, useState } from 'react';
import { Box } from '@mantine/core';
import { prefersReducedMotion } from '../utils/motion';
import styles from './SheetPages.module.css';

const PAGE_MS = 400;

export function useLingering(opened: boolean): boolean {
  const [drawn, setDrawn] = useState(opened);
  if (opened && !drawn) setDrawn(true);
  useEffect(() => {
    if (opened || !drawn) return undefined;
    const timer = setTimeout(() => setDrawn(false), prefersReducedMotion() ? 0 : PAGE_MS);
    return () => clearTimeout(timer);
  }, [opened, drawn]);
  return opened || drawn;
}

type BoxProps = React.ComponentPropsWithoutRef<'div'> & { ref?: React.Ref<HTMLDivElement>; [data: `data-${string}`]: string | true | undefined };

export const SheetPages: React.FC<BoxProps> = ({ className = '', ...props }) => (
  <Box {...props} className={`${styles.pages} ${className}`} />
);

interface SheetPageProps extends BoxProps {
  deeper?: boolean;
  away?: boolean;
  leaving?: boolean;
}

export const SheetPage: React.FC<SheetPageProps> = ({ deeper = false, away = false, leaving = false, className = '', ...props }) => (
  <Box
    {...props}
    className={`${styles.page} ${deeper ? styles.deeper : ''} ${className}`}
    data-sheet-page=""
    data-away={away || undefined}
    data-leaving={leaving || undefined}
    inert={leaving}
  />
);

export const PageAndNext: React.FC<{ children: React.ReactNode; next: React.ReactNode | null }> = ({ children, next }) => {
  const there = next !== null;
  const drawn = useLingering(there);
  const last = useRef(next);
  if (there) last.current = next;
  const [atOnce, setAtOnce] = useState(there);
  if (atOnce && !drawn) setAtOnce(false);
  return (
    <SheetPages>
      <SheetPage away={there}>{children}</SheetPage>
      {drawn && <SheetPage deeper leaving={!there} data-at-once={atOnce || undefined}>{last.current}</SheetPage>}
    </SheetPages>
  );
};
