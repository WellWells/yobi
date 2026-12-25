import type { RecapView } from '../../../shared/recap';

export const RECAP_AWAY_MS = 60_000;
export const RECAP_MIN_TURNS = 3;
export const ACTIVITY_STEP_MS = 10_000;

export interface RecapArm {
  path: string;
  at: string;
  manual: boolean;
}

export interface RecapState {
  armed: RecapArm | null;
  dismissed: ReadonlySet<string>;
  pendingOpen: string | null;
}

export const INITIAL_RECAP_STATE: RecapState = { armed: null, dismissed: new Set(), pendingOpen: null };

export interface RecapContext {
  path: string;
  recap: RecapView | null;
  turnCount: number;
  pending: boolean;
}

export type RecapEvent =
  | { kind: 'returned'; awayMs: number; ctx: RecapContext }
  | { kind: 'opened'; path: string }
  | { kind: 'loaded'; ctx: RecapContext; now: number }
  | { kind: 'manual'; ctx: RecapContext }
  | { kind: 'sendStarted' }
  | { kind: 'dismiss' }
  | { kind: 'switched'; path: string };

export function recapKey(path: string, at: string): string {
  return `${path}\n${at}`;
}

function arm(state: RecapState, ctx: RecapContext): RecapState {
  if (!ctx.recap || ctx.pending) return state;
  return { ...state, armed: { path: ctx.path, at: ctx.recap.at, manual: false } };
}

export function reduceRecap(state: RecapState, event: RecapEvent): RecapState {
  switch (event.kind) {
    case 'returned':
      return event.awayMs >= RECAP_AWAY_MS ? arm(state, event.ctx) : state;
    case 'opened':
      return { ...state, pendingOpen: event.path };
    case 'loaded': {
      if (state.pendingOpen !== event.ctx.path) return state;
      const judged = { ...state, pendingOpen: null };
      const at = Date.parse(event.ctx.recap?.at ?? '');
      return Number.isFinite(at) && event.now - at >= RECAP_AWAY_MS ? arm(judged, event.ctx) : judged;
    }
    case 'manual':
      return { ...state, armed: { path: event.ctx.path, at: event.ctx.recap?.at ?? '', manual: true } };
    case 'sendStarted':
      return state.armed ? { ...state, armed: null } : state;
    case 'dismiss': {
      if (!state.armed) return state;
      const dismissed = new Set(state.dismissed);
      dismissed.add(recapKey(state.armed.path, state.armed.at));
      return { ...state, armed: null, dismissed };
    }
    case 'switched':
      return state.armed && state.armed.path !== event.path ? { ...state, armed: null } : state;
    default:
      return state;
  }
}

export type RecapDisplay = 'recap' | 'empty' | null;

export function shouldShowRecap(state: RecapState, ctx: RecapContext & { currentView: string }): RecapDisplay {
  const { armed } = state;
  if (!armed || armed.path !== ctx.path || ctx.currentView !== 'chat') return null;
  if (armed.manual) {
    if (!ctx.recap) return armed.at === '' && ctx.turnCount > 0 ? 'empty' : null;
    return ctx.recap.at === armed.at ? 'recap' : null;
  }
  if (!ctx.recap || ctx.recap.at !== armed.at) return null;
  if (ctx.recap.behind) return null;
  if (ctx.turnCount < RECAP_MIN_TURNS || ctx.pending) return null;
  return state.dismissed.has(recapKey(armed.path, armed.at)) ? null : 'recap';
}

export interface RecapPresentation {
  line: RecapDisplay;
  icon: { fresh: boolean } | null;
}

export function presentRecap(
  state: RecapState,
  ctx: RecapContext & { currentView: string; enabled: boolean },
): RecapPresentation {
  const display = shouldShowRecap(state, ctx);
  const line = state.armed?.manual ? display : null;
  if (line || !ctx.enabled || ctx.currentView !== 'chat') return { line, icon: null };
  if (!ctx.recap || ctx.turnCount < RECAP_MIN_TURNS) return { line, icon: null };
  return { line, icon: { fresh: display === 'recap' } };
}

export interface ActivityState {
  lastActiveAt: number;
  focused: boolean;
}

export function trackActivity(
  state: ActivityState,
  event: 'focus' | 'blur' | 'input',
  now: number,
): { state: ActivityState; awayMs: number | null } {
  if (event === 'blur') return { state: { lastActiveAt: now, focused: false }, awayMs: null };
  if (event === 'focus') return { state: { lastActiveAt: now, focused: true }, awayMs: now - state.lastActiveAt };
  if (!state.focused) return { state, awayMs: null };
  const gap = now - state.lastActiveAt;
  if (gap < ACTIVITY_STEP_MS) return { state, awayMs: null };
  return { state: { lastActiveAt: now, focused: true }, awayMs: gap };
}
