import { startTransition, useEffect, useState } from 'react';
import { onIdle } from '../../utils/idle';

/** Turns drawn when a conversation opens; the rest are added above them while the renderer is idle. */
export const FIRST_PAINT_TURNS = 8;
/** Older turns added per idle step. */
export const TURNS_PER_IDLE_STEP = 8;
/**
 * The longest one step waits for idle time. A hidden window draws no frames, so idle callbacks
 * only come at their timeout, so the step needs a short one.
 */
export const IDLE_STEP_TIMEOUT_MS = 200;

interface DeferredStart {
  path: string;
  start: number;
}

function openingStart(turnCount: number): number {
  return Math.max(0, turnCount - FIRST_PAINT_TURNS);
}

/**
 * The index of the first turn to draw. Creating every turn of a long conversation is one long task
 * (React, Markdown and the first layout of each answer), so a newly opened conversation draws only
 * its last turns and grows upwards in idle transitions until it starts at 0. Older turns are late,
 * never removed: find in conversation and selection-to-Markdown read the DOM, and `drawAll` (the
 * find bar is open) draws them all at once. A turn arriving or a rewind never hides drawn turns.
 */
export function useDeferredTurns(path: string, turnCount: number, drawAll: boolean): number {
  const [state, setState] = useState<DeferredStart>(() => ({ path, start: openingStart(turnCount) }));

  // Decided during render, so a newly opened conversation is never painted whole first.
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
