import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Box } from '@mantine/core';
import { readerScrolledUp, type ScrollMetrics } from '../../hooks/useStickToBottom';
import { useScrollEdgeFade } from '../../hooks/useScrollEdgeFade';

export const TRACE_MAX_HEIGHT = 'min(40vh, 360px)';

const FOLLOW_SLACK_PX = 16;

export function traceFollowsAfterScroll(following: boolean, previous: ScrollMetrics, next: ScrollMetrics): boolean {
  if (next.height - next.top - next.viewport <= FOLLOW_SLACK_PX) return true;
  if (readerScrolledUp(previous, next)) return false;
  return following;
}

function readMetrics(el: HTMLElement): ScrollMetrics {
  return { top: el.scrollTop, height: el.scrollHeight, viewport: el.clientHeight };
}

const BOX_STYLE = {
  maxHeight: TRACE_MAX_HEIGHT,
  overflowY: 'auto',
  margin: -4,
  padding: 4,
} as const;

interface TraceScrollProps {
  follow: boolean;
  children: ReactNode;
}

export function TraceScroll({ follow, children }: TraceScrollProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const fadeClass = useScrollEdgeFade(boxRef);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (follow && box) box.scrollTop = box.scrollHeight;
  }, [follow]);

  useEffect(() => {
    const box = boxRef.current;
    const content = contentRef.current;
    if (!follow || !box || !content) return undefined;
    let following = true;
    let last = readMetrics(box);
    const onScroll = (): void => {
      const now = readMetrics(box);
      following = traceFollowsAfterScroll(following, last, now);
      last = now;
    };
    const observer = new ResizeObserver(() => {
      if (!following) return;
      box.scrollTop = box.scrollHeight;
      last = readMetrics(box);
    });
    box.addEventListener('scroll', onScroll, { passive: true });
    observer.observe(content);
    return () => {
      box.removeEventListener('scroll', onScroll);
      observer.disconnect();
    };
  }, [follow]);

  return (
    <Box ref={boxRef} className={fadeClass} style={BOX_STYLE} data-trace-scroll="">
      <Box ref={contentRef}>{children}</Box>
    </Box>
  );
}
