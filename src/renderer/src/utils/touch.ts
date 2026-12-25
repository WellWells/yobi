export const FINGER_QUERY = '(pointer: coarse)';

export function worksByFinger(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.(FINGER_QUERY).matches;
}

function keyboardOnScreen(): boolean {
  return document.documentElement.hasAttribute('data-keyboard');
}

export function enterSends(): boolean {
  return !worksByFinger() && !keyboardOnScreen();
}

export function isSendKey(event: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'ctrlKey' | 'metaKey'>): boolean {
  if (event.key !== 'Enter' || event.shiftKey) return false;
  return event.ctrlKey || event.metaKey || enterSends();
}
