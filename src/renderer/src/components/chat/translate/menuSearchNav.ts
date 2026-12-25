const ITEM_SELECTOR = '[data-menu-item]:not([data-disabled])';
const ACTIVE_ATTR = 'data-menu-active';

export type MenuNavKey = 'ArrowDown' | 'ArrowUp';

export function isMenuNavKey(key: string): key is MenuNavKey {
  return key === 'ArrowDown' || key === 'ArrowUp';
}

export function nextMenuIndex(current: number, count: number, key: MenuNavKey): number {
  if (count <= 0) return -1;
  if (key === 'ArrowDown') return current < 0 || current >= count - 1 ? 0 : current + 1;
  return current <= 0 ? count - 1 : current - 1;
}

export { isComposingKey } from '../../../utils/imeKeys';

export function isTypingKey(event: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): boolean {
  return event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey;
}

export function menuDropdownOf(node: Element | null): HTMLElement | null {
  return node?.closest<HTMLElement>('[data-menu-dropdown]') ?? null;
}

export function isSubmenuTargetOf(dropdown: HTMLElement | null, node: EventTarget | null): boolean {
  const targetId = dropdown?.getAttribute('aria-labelledby');
  return !!targetId && node instanceof Element && node.id === targetId;
}

export function isSubmenuKeyboardFocus(dropdown: HTMLElement | null, active: Element | null): boolean {
  if (!dropdown || !active) return false;
  return dropdown.contains(active) || isSubmenuTargetOf(dropdown, active);
}

export const SUBMENU_FOCUS_DELAY_MS = 40;

export function watchSubmenuKeyboardFocus(input: HTMLElement): () => void {
  const dropdown = menuDropdownOf(input);
  if (!dropdown) return () => undefined;
  const takeOver = (event: FocusEvent): void => {
    if (event.target !== input && isSubmenuTargetOf(dropdown, event.relatedTarget)) input.focus();
  };
  dropdown.addEventListener('focusin', takeOver);
  const timer = window.setTimeout(() => {
    if (isSubmenuKeyboardFocus(dropdown, document.activeElement)) input.focus();
  }, SUBMENU_FOCUS_DELAY_MS);
  return () => {
    dropdown.removeEventListener('focusin', takeOver);
    window.clearTimeout(timer);
  };
}

export const OVER_SEARCH = { 'data-over-search': '' } as const;

export function menuItemsOf(dropdown: HTMLElement | null): HTMLElement[] {
  if (!dropdown) return [];
  return Array.from(dropdown.querySelectorAll<HTMLElement>(ITEM_SELECTOR))
    .filter((item) => item.closest('[data-menu-dropdown]') === dropdown && !item.hasAttribute('data-over-search'));
}

export function clearMenuActive(dropdown: HTMLElement | null): void {
  for (const item of menuItemsOf(dropdown)) item.removeAttribute(ACTIVE_ATTR);
}

export function setMenuActive(dropdown: HTMLElement | null, item: HTMLElement | null): void {
  clearMenuActive(dropdown);
  if (!item) return;
  item.setAttribute(ACTIVE_ATTR, 'true');
  item.scrollIntoView({ block: 'nearest' });
}

export function moveMenuActive(dropdown: HTMLElement | null, key: MenuNavKey): boolean {
  const items = menuItemsOf(dropdown);
  if (items.length === 0) return false;
  const current = items.findIndex((item) => item.hasAttribute(ACTIVE_ATTR));
  setMenuActive(dropdown, items[nextMenuIndex(current, items.length, key)] ?? null);
  return true;
}

export function pickMenuActive(dropdown: HTMLElement | null): boolean {
  const target = menuItemsOf(dropdown).find((item) => item.hasAttribute(ACTIVE_ATTR));
  if (!target) return false;
  if (target.hasAttribute('data-sub-menu-item')) {
    target.focus();
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  } else {
    target.click();
  }
  return true;
}
