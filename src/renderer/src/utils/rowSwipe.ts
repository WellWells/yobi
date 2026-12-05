export const SWIPE = {
  AXIS_LOCK_PX: 8,
  AXIS_DOMINANCE: 1.6,
  ACTION_WIDTH_PX: 64,
  OPEN_FRACTION: 0.5,
  FLING_PROJECTION_MS: 120,
  VELOCITY_WINDOW_MS: 80,
  FULL_SWIPE_FRACTION: 0.6,
  FULL_SWIPE_MIN_EXTRA_PX: 40,
  FULL_SWIPE_MAX_FRACTION: 0.9,
  FULL_SWIPE_HYSTERESIS_PX: 12,
  RUBBER_BAND: 0.55,
  IDLE_END_MS: 140,
  TAIL_QUIET_MS: 90,
  TAIL_GROWTH: 1.15,
  DECAY_RUN_TO_END: 6,
  DECAY_MIN_RATIO: 0.6,
  DECAY_MIN_MAGNITUDE: 0.5,
  LINE_HEIGHT_PX: 16,
  SNAP_MS: 200,
} as const;

export type SwipeSide = 'leading' | 'trailing';

export interface SwipeLayout {
  width: number;
  leading: number;
  trailing: number;
  leadingFull: boolean;
  trailingFull: boolean;
}

interface Sample { t: number; d: number }

export interface SwipeMachine {
  phase: 'idle' | 'tracking' | 'tail';
  axis: 'pending' | 'x' | 'y';
  row: string | null;
  layout: SwipeLayout | null;
  offset: number;
  origin: number;
  travel: number;
  accX: number;
  accY: number;
  lastAt: number;
  lastMagnitude: number;
  decayRun: number;
  samples: readonly Sample[];
  armed: SwipeSide | null;
}

export interface WheelInput {
  row: string;
  layout: SwipeLayout;
  dx: number;
  dy: number;
  t: number;
}

export interface SwipeCommit { row: string; side: SwipeSide }

export interface SwipeStep {
  machine: SwipeMachine;
  preventDefault: boolean;
  commit: SwipeCommit | null;
}

export function initialSwipeMachine(): SwipeMachine {
  return {
    phase: 'idle', axis: 'pending', row: null, layout: null, offset: 0, origin: 0, travel: 0,
    accX: 0, accY: 0, lastAt: 0, lastMagnitude: 0, decayRun: 0, samples: [], armed: null,
  };
}

export function wheelDeltaPx(deltaX: number, deltaY: number, deltaMode: number): { dx: number; dy: number } {
  const scale = deltaMode === 1 ? SWIPE.LINE_HEIGHT_PX : 1;
  return { dx: deltaX * scale, dy: deltaY * scale };
}

function sideOf(offset: number): SwipeSide | null {
  if (offset < 0) return 'trailing';
  if (offset > 0) return 'leading';
  return null;
}

function sideWidth(layout: SwipeLayout, side: SwipeSide): number {
  return side === 'leading' ? layout.leading : layout.trailing;
}

function sideFull(layout: SwipeLayout, side: SwipeSide): boolean {
  return side === 'leading' ? layout.leadingFull : layout.trailingFull;
}

export function rubberBand(overshoot: number, dimension: number): number {
  if (overshoot <= 0 || dimension <= 0) return 0;
  return (overshoot * SWIPE.RUBBER_BAND * dimension) / (dimension + SWIPE.RUBBER_BAND * overshoot);
}

export function fullSwipeThreshold(layout: SwipeLayout, side: SwipeSide): number {
  const wanted = Math.max(layout.width * SWIPE.FULL_SWIPE_FRACTION, sideWidth(layout, side) + SWIPE.FULL_SWIPE_MIN_EXTRA_PX);
  return Math.min(wanted, layout.width * SWIPE.FULL_SWIPE_MAX_FRACTION);
}

function clampToOrigin(raw: number, origin: number): number {
  if (origin < 0) return Math.min(raw, 0);
  if (origin > 0) return Math.max(raw, 0);
  return raw;
}

export function swipeOffset(raw: number, origin: number, layout: SwipeLayout): number {
  const clamped = clampToOrigin(raw, origin);
  const side = sideOf(clamped);
  if (!side) return 0;
  const sign = side === 'trailing' ? -1 : 1;
  const distance = Math.abs(clamped);
  const open = sideWidth(layout, side);
  if (sideFull(layout, side) && open > 0) return sign * Math.min(distance, layout.width);
  if (distance <= open) return sign * distance;
  return sign * (open + rubberBand(distance - open, layout.width));
}

function nextArmed(offset: number, layout: SwipeLayout, wasArmed: SwipeSide | null): SwipeSide | null {
  const side = sideOf(offset);
  if (!side || !sideFull(layout, side) || sideWidth(layout, side) <= 0) return null;
  const threshold = fullSwipeThreshold(layout, side);
  const slack = wasArmed === side ? SWIPE.FULL_SWIPE_HYSTERESIS_PX : 0;
  return Math.abs(offset) >= threshold - slack ? side : null;
}

export function releaseVelocity(samples: readonly Sample[], t: number): number {
  const recent = samples.filter((s) => s.t >= t - SWIPE.VELOCITY_WINDOW_MS);
  if (recent.length === 0) return 0;
  return recent.reduce((sum, s) => sum + s.d, 0) / SWIPE.VELOCITY_WINDOW_MS;
}

export function snapTarget(offset: number, origin: number, velocity: number, layout: SwipeLayout): number {
  const projected = clampToOrigin(offset + velocity * SWIPE.FLING_PROJECTION_MS, origin);
  const side = sideOf(projected);
  if (!side) return 0;
  const open = sideWidth(layout, side);
  if (open <= 0 || Math.abs(projected) < open * SWIPE.OPEN_FRACTION) return 0;
  return side === 'trailing' ? -open : open;
}

function step(machine: SwipeMachine, preventDefault = false, commit: SwipeCommit | null = null): SwipeStep {
  return { machine, preventDefault, commit };
}

function isDecaying(previous: number, magnitude: number): boolean {
  return magnitude >= SWIPE.DECAY_MIN_MAGNITUDE
    && magnitude < previous
    && magnitude >= previous * SWIPE.DECAY_MIN_RATIO;
}

function startGesture(m: SwipeMachine): SwipeMachine {
  const open = m.row !== null && m.offset !== 0;
  return {
    ...m,
    phase: 'tracking', axis: 'pending', accX: 0, accY: 0, travel: 0, samples: [], armed: null,
    decayRun: 0, lastMagnitude: 0,
    row: open ? m.row : null, layout: open ? m.layout : null, offset: open ? m.offset : 0,
  };
}

function lockAxis(m: SwipeMachine, input: WheelInput): SwipeStep {
  const horizontal = Math.abs(m.accX) > SWIPE.AXIS_DOMINANCE * Math.abs(m.accY);
  if (!horizontal) {
    return step({ ...m, axis: 'y', row: null, layout: null, offset: 0, origin: 0 });
  }
  const sameRow = m.row === input.row;
  const origin = sameRow ? m.offset : 0;
  const travel = -m.accX;
  const offset = swipeOffset(origin + travel, origin, input.layout);
  return step({
    ...m,
    axis: 'x', row: input.row, layout: input.layout, origin, travel, offset,
    samples: [{ t: input.t, d: travel }],
    armed: nextArmed(offset, input.layout, null),
  }, true);
}

export function swipeWheel(machine: SwipeMachine, input: WheelInput): SwipeStep {
  const magnitude = Math.hypot(input.dx, input.dy);
  let m = machine;

  if (m.phase === 'tail') {
    const quiet = input.t - m.lastAt >= SWIPE.TAIL_QUIET_MS;
    const growing = magnitude > m.lastMagnitude * SWIPE.TAIL_GROWTH + 1;
    if (!quiet && !growing) {
      return step({ ...m, lastAt: input.t, lastMagnitude: magnitude }, m.axis === 'x');
    }
    m = { ...m, phase: 'idle' };
  }
  if (m.phase === 'idle') m = startGesture(m);

  const previous = m.lastMagnitude;
  m = { ...m, lastAt: input.t, lastMagnitude: magnitude };

  if (m.axis === 'pending') {
    m = { ...m, accX: m.accX + input.dx, accY: m.accY + input.dy };
    if (Math.max(Math.abs(m.accX), Math.abs(m.accY)) < SWIPE.AXIS_LOCK_PX) {
      return step(m, Math.abs(m.accX) > Math.abs(m.accY));
    }
    return lockAxis(m, input);
  }

  if (m.axis === 'y' || !m.layout || m.row === null) return step(m);

  const decayRun = isDecaying(previous, magnitude) ? m.decayRun + 1 : 0;
  const travel = m.travel - input.dx;
  const offset = swipeOffset(m.origin + travel, m.origin, m.layout);
  const samples = [...m.samples, { t: input.t, d: -input.dx }]
    .filter((s) => s.t >= input.t - SWIPE.VELOCITY_WINDOW_MS);
  m = { ...m, travel, offset, samples, decayRun, armed: nextArmed(offset, m.layout, m.armed) };
  if (SWIPE.DECAY_RUN_TO_END > 0 && decayRun >= SWIPE.DECAY_RUN_TO_END) {
    const ended = swipeEnd(m, input.t);
    return { ...ended, preventDefault: true };
  }
  return step(m, true);
}

export function swipeEnd(machine: SwipeMachine, t: number): SwipeStep {
  const m = machine;
  if (m.phase !== 'tracking') return step(m);
  if (m.axis !== 'x' || !m.layout || m.row === null) {
    return step({ ...m, phase: 'tail', axis: m.axis === 'x' ? 'x' : 'y', lastAt: t });
  }
  if (m.armed) {
    const sign = m.armed === 'trailing' ? -1 : 1;
    return step(
      { ...m, phase: 'tail', lastAt: t, offset: sign * m.layout.width },
      false,
      { row: m.row, side: m.armed },
    );
  }
  const target = snapTarget(m.offset, m.origin, releaseVelocity(m.samples, t), m.layout);
  return step({
    ...m,
    phase: 'tail', lastAt: t, offset: target, armed: null, samples: [],
    row: target === 0 ? null : m.row,
    layout: target === 0 ? null : m.layout,
  });
}

export function swipeTick(machine: SwipeMachine, t: number): SwipeStep {
  if (machine.phase === 'tracking' && t - machine.lastAt >= SWIPE.IDLE_END_MS) return swipeEnd(machine, t);
  if (machine.phase === 'tail' && t - machine.lastAt >= SWIPE.TAIL_QUIET_MS) {
    return step({ ...machine, phase: 'idle' });
  }
  return step(machine);
}

export function swipeBegin(machine: SwipeMachine): SwipeMachine {
  return machine;
}

export function swipeClose(machine: SwipeMachine): SwipeMachine {
  if (machine.phase === 'tracking' && machine.axis === 'x') return machine;
  if (machine.row === null && machine.offset === 0) return machine;
  return { ...machine, row: null, layout: null, offset: 0, origin: 0, armed: null };
}

export function swipeForget(machine: SwipeMachine, row: string): SwipeMachine {
  if (machine.row !== row) return machine;
  const phase = machine.phase === 'tracking' ? 'tail' : machine.phase;
  return { ...machine, phase, row: null, layout: null, offset: 0, origin: 0, armed: null };
}

export interface RowSwipeView {
  offset: number;
  tracking: boolean;
  armed: SwipeSide | null;
}

export const CLOSED_VIEW: RowSwipeView = { offset: 0, tracking: false, armed: null };

export function rowView(machine: SwipeMachine, row: string): RowSwipeView {
  if (machine.row !== row) return CLOSED_VIEW;
  return {
    offset: machine.offset,
    tracking: machine.phase === 'tracking' && machine.axis === 'x',
    armed: machine.armed,
  };
}

export function swipeTransition(tracking: boolean, reducedMotion: boolean): string | undefined {
  if (tracking || reducedMotion) return undefined;
  return `transform ${SWIPE.SNAP_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)`;
}

export function swipeAnchorElement(row: Element): Element {
  return row.closest('[data-swipe-row]') ?? row;
}

export function menuAnchorUnderRow(
  rect: { left: number; top: number; bottom: number; width: number },
): { x: number; y: number; height: number } {
  const bottom = Math.round(rect.bottom);
  return { x: Math.round(rect.left + rect.width / 2), y: bottom, height: bottom - Math.round(rect.top) };
}
