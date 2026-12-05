import type { CSSProperties } from 'react';
import type { FloatingPosition } from '@mantine/core';

export type MenuDirection = 'up' | 'down';

export function composerMenuDirection(centered: boolean): MenuDirection {
  return centered ? 'down' : 'up';
}

export function composerMenuPosition(direction: MenuDirection, align: 'start' | 'end'): FloatingPosition {
  return `${direction === 'up' ? 'top' : 'bottom'}-${align}`;
}

const SUGGEST_GAP = 6;
const SUGGEST_EDGE_MARGIN = 8;
export const SUGGEST_MIN_HEIGHT = 160;
export const SUGGEST_MAX_HEIGHT = 320;

export function suggestListEdge(direction: MenuDirection): CSSProperties {
  return direction === 'up'
    ? { bottom: '100%', marginBottom: SUGGEST_GAP }
    : { top: '100%', marginTop: SUGGEST_GAP };
}

export function suggestListMaxHeight(
  direction: MenuDirection,
  anchor: { top: number; bottom: number },
  viewportHeight: number,
): number {
  const room = direction === 'up'
    ? anchor.top - SUGGEST_GAP - SUGGEST_EDGE_MARGIN
    : viewportHeight - anchor.bottom - SUGGEST_GAP - SUGGEST_EDGE_MARGIN;
  return Math.max(SUGGEST_MIN_HEIGHT, Math.min(SUGGEST_MAX_HEIGHT, Math.floor(room)));
}
