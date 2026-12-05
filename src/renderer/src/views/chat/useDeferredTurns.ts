import { startTransition, useEffect, useState } from 'react';
import { onIdle } from '../../utils/idle';

export const FIRST_PAINT_TURNS = 8;
export const TURNS_PER_IDLE_STEP = 8;
export const IDLE_STEP_TIMEOUT_MS = 200;

interface DeferredStart {
  path: string;
  start: number;
}

function openingStart(turnCount: number): number {
  return Math.max(0, turnCount - FIRST_PAINT_TURNS);
}

export function useDeferredTurns(path: string, turnCount: number, drawAll: boolean): number {
  const [state, setState] = useState<DeferredStart>(() => ({ path, start: openingStart(turnCount) }));

  let start = state.path === path ? state.start : openingStart(turnCount);
  if (drawAll) start = 0;
  start = Math.min(start, openingStart(turnCount));
  if (state.path !== path || state.start !== start) setState({ path, start });

  useEffect(() => {
    if (start === 0) return undefined;
    return onIdle(() => {
      startTransition(() => {
        setState((prev) => (prev.path === path
          ? { path, start: Math.max(0, prev.start - TURNS_PER_IDLE_STEP) }
          : prev));
      });
    }, IDLE_STEP_TIMEOUT_MS);
  }, [path, start]);

  return start;
}
