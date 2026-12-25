import { useShortcutAction } from './useShortcutAction';

export const REGION_ATTR = 'data-region';

export const REGION_FOCUS_OR = '||';
const TABBABLE = [
  'button:not([disabled])', 'a[href]', 'input:not([disabled]):not([type="hidden"])', 'select:not([disabled])',
  'textarea:not([disabled])', '[tabindex="0"]', '[contenteditable="true"]',
].join(', ');

function drawn(el: Element): boolean {
  return el.getClientRects().length > 0 && !el.closest('[inert]');
}

export function regionsIn(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(`[${REGION_ATTR}]`)).filter(drawn);
}

export function nextRegionIndex(count: number, current: number, step: 1 | -1): number | null {
  if (count === 0) return null;
  if (current < 0) return step === 1 ? 0 : count - 1;
  return (current + step + count) % count;
}

export function regionHolding(regions: readonly HTMLElement[], active: Element | null): number {
  let found = -1;
  regions.forEach((region, index) => {
    if (active && region.contains(active)) found = index;
  });
  return found;
}

export function focusRegion(region: HTMLElement): void {
  const regions = regionsIn(region);
  const own = (el: Element): boolean => drawn(el) && !regions.some((inner) => inner !== region && inner.contains(el));
  const preferred = (region.dataset.regionFocus ?? '').split(REGION_FOCUS_OR).map((s) => s.trim()).filter(Boolean);
  const target = [...preferred, TABBABLE].reduce<HTMLElement | undefined>(
    (found, selector) => found ?? Array.from(region.querySelectorAll<HTMLElement>(selector)).find(own),
    undefined,
  );
  if (target) {
    target.focus();
    return;
  }
  if (!region.hasAttribute('tabindex')) region.setAttribute('tabindex', '-1');
  region.focus();
}

export function cycleRegion(step: 1 | -1, root: Document = document): void {
  const regions = regionsIn(root);
  const index = nextRegionIndex(regions.length, regionHolding(regions, root.activeElement), step);
  const region = index === null ? undefined : regions[index];
  if (region) focusRegion(region);
}

export function useRegionCycle(): void {
  useShortcutAction('nav.nextRegion', () => cycleRegion(1));
  useShortcutAction('nav.previousRegion', () => cycleRegion(-1));
}
