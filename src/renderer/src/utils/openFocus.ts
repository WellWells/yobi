export interface PendingOpenFocus {
  path: string;
  held: Element | null;
}

export type OpenFocusTarget = 'wait' | 'chat' | 'assistant' | 'none';

export interface OpenFocusState {
  pending: PendingOpenFocus | null;
  selectedPath: string | null | undefined;
  loaded: boolean;
  isDocument: boolean;
  assistantOpen: boolean;
  active: Element | null;
  body: Element | null;
}

export function openFocusTarget(state: OpenFocusState): OpenFocusTarget {
  const { pending } = state;
  if (!pending) return 'none';
  if (state.selectedPath !== pending.path) return 'none';
  if (!state.loaded) return 'wait';
  const moved = state.active !== null && state.active !== state.body && state.active !== pending.held;
  if (moved) return 'none';
  if (state.isDocument) return state.assistantOpen ? 'assistant' : 'none';
  return 'chat';
}
