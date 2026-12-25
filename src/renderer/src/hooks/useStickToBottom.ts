import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { isTypingTarget } from '../utils/domUtils';
import { scrollBehavior } from '../utils/motion';

const NEAR_BOTTOM_PX = 80;

export const RELEASE_FOLLOW_EVENT = 'yobi:release-follow';

export function releaseFollow(from: Element | null): void {
  from?.dispatchEvent(new Event(RELEASE_FOLLOW_EVENT, { bubbles: true }));
}

export function isNearBottom(scrollTop: number, scrollHeight: number, clientHeight: number): boolean {
  return scrollHeight - scrollTop - clientHeight <= NEAR_BOTTOM_PX;
}

export interface ScrollMetrics {
  top: number;
  height: number;
  viewport: number;
}

export function readerScrolledUp(previous: ScrollMetrics, next: ScrollMetrics): boolean {
  const clamped = next.height < previous.height || next.viewport > previous.viewport;
  return !clamped && next.top < previous.top - 1;
}

function readMetrics(container: HTMLElement): ScrollMetrics {
  return { top: container.scrollTop, height: container.scrollHeight, viewport: container.clientHeight };
}

function scrollParent(node: HTMLElement | null): HTMLElement | null {
  for (let element = node?.parentElement ?? null; element; element = element.parentElement) {
    const { overflowY } = getComputedStyle(element);
    if (overflowY === 'auto' || overflowY === 'scroll') return element;
  }
  return null;
}

export type ScrollMove = 'jump' | 'follow' | 'none';

export interface ScrollSnapshot {
  path: string;
  turns: number;
  pending: number;
}

export function scrollMoveFor(previous: ScrollSnapshot | null, next: ScrollSnapshot, traceHeldOpen = false): ScrollMove {
  const landed = previous !== null && next.pending < previous.pending && next.turns === previous.turns + 1;
  if (landed && traceHeldOpen) return 'none';
  if (!previous || previous.path !== next.path) return 'jump';
  if (next.turns > previous.turns || next.pending > previous.pending) return 'follow';
  return 'none';
}

export function useStickToBottom(
  contentRef: RefObject<HTMLElement | null>,
  rebindKey: string,
): { follow: () => void; jump: () => void } {
  const following = useRef(false);
  const containerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const content = contentRef.current;
    const container = scrollParent(content);
    if (!content || !container) return;
    containerRef.current = container;

    let last = readMetrics(container);
    const onScroll = (): void => {
      const now = readMetrics(container);
      const scrolledUp = readerScrolledUp(last, now);
      last = now;
      if (isNearBottom(now.top, now.height, now.viewport)) following.current = true;
      else if (scrolledUp) following.current = false;
    };
    container.addEventListener('scroll', onScroll, { passive: true });
    const release = (): void => { following.current = false; };
    container.addEventListener(RELEASE_FOLLOW_EVENT, release);

    const observer = new ResizeObserver(() => {
      const writing = content.contains(document.activeElement) && isTypingTarget(document.activeElement);
      if (!following.current || writing) return;
      container.scrollTop = container.scrollHeight;
      last = readMetrics(container);
    });
    observer.observe(content);
    observer.observe(container);

    return () => {
      container.removeEventListener('scroll', onScroll);
      container.removeEventListener(RELEASE_FOLLOW_EVENT, release);
      observer.disconnect();
      containerRef.current = null;
    };
  }, [contentRef, rebindKey]);

  const follow = useCallback((): void => {
    following.current = true;
    const container = containerRef.current;
    if (container) container.scrollTo({ top: container.scrollHeight, behavior: scrollBehavior() });
  }, []);

  const jump = useCallback((): void => {
    following.current = true;
    const container = containerRef.current ?? scrollParent(contentRef.current);
    if (container) container.scrollTop = container.scrollHeight;
  }, [contentRef]);

  return { follow, jump };
}
