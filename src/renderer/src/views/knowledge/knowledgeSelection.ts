export interface KbSelection {
  selected: ReadonlySet<string>;
  anchor: string | null;
  focus: string | null;
}

export interface SelectMods {
  toggle: boolean;
  range: boolean;
}

export type ListMove = 'up' | 'down' | 'home' | 'end' | 'pageUp' | 'pageDown';

export const EMPTY_SELECTION: KbSelection = { selected: new Set(), anchor: null, focus: null };

function rangeOf(order: readonly string[], from: string, to: string): string[] {
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  if (a < 0 || b < 0) return [to];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

function liveAnchor(state: KbSelection, order: readonly string[]): string | null {
  return state.anchor !== null && order.includes(state.anchor) ? state.anchor : null;
}

export function clickSelect(state: KbSelection, rel: string, mods: SelectMods, order: readonly string[]): KbSelection {
  const anchor = liveAnchor(state, order);
  if (mods.range && anchor !== null) {
    const range = rangeOf(order, anchor, rel);
    return { selected: new Set(mods.toggle ? [...state.selected, ...range] : range), anchor, focus: rel };
  }
  if (mods.toggle) {
    const selected = new Set(state.selected);
    if (selected.has(rel)) selected.delete(rel);
    else selected.add(rel);
    return { selected, anchor: rel, focus: rel };
  }
  return { selected: new Set([rel]), anchor: rel, focus: rel };
}

export function moveSelect(state: KbSelection, move: ListMove, mods: SelectMods, order: readonly string[], page: number): KbSelection | null {
  if (order.length === 0) return null;
  const at = state.focus === null ? -1 : order.indexOf(state.focus);
  const step = Math.max(1, page);
  const wanted = {
    up: at < 0 ? 0 : at - 1,
    down: at < 0 ? 0 : at + 1,
    home: 0,
    end: order.length - 1,
    pageUp: at < 0 ? 0 : at - step,
    pageDown: at < 0 ? 0 : at + step,
  }[move];
  const rel = order[Math.min(order.length - 1, Math.max(0, wanted))] ?? '';
  if (mods.range) {
    const anchor = liveAnchor(state, order) ?? (at >= 0 ? order[at] ?? rel : rel);
    const range = rangeOf(order, anchor, rel);
    return { selected: new Set(mods.toggle ? [...state.selected, ...range] : range), anchor, focus: rel };
  }
  if (mods.toggle) return { ...state, focus: rel };
  return { selected: new Set([rel]), anchor: rel, focus: rel };
}

export function contextSelect(state: KbSelection, rel: string): KbSelection {
  if (state.selected.has(rel)) return { ...state, focus: rel };
  return { selected: new Set([rel]), anchor: rel, focus: rel };
}

export function selectedInOrder(selected: ReadonlySet<string>, order: readonly string[]): string[] {
  return order.filter((rel) => selected.has(rel));
}

const FOCUS_ONLY_KEYS = new Set(['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock']);

export function rowKeyReachesList(key: string): boolean {
  return !FOCUS_ONLY_KEYS.has(key);
}

export function listMoveOf(key: string): ListMove | null {
  switch (key) {
    case 'ArrowUp': return 'up';
    case 'ArrowDown': return 'down';
    case 'Home': return 'home';
    case 'End': return 'end';
    case 'PageUp': return 'pageUp';
    case 'PageDown': return 'pageDown';
    default: return null;
  }
}
