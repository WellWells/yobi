import { prefersReducedMotion } from '../utils/motion';
import { SHEET_CURVE, SHEET_OUT_MS } from './sheetPlace';

function sameState(from: Element, to: Element): void {
  const copies = to.querySelectorAll('*');
  from.querySelectorAll('*').forEach((element, at) => {
    const copy = copies[at];
    if (element.scrollTop > 0) copy.scrollTop = element.scrollTop;
    if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) (copy as HTMLInputElement).value = element.value;
  });
}

export function leaveBehind(header: HTMLElement | null, deeper: boolean): void {
  const root = header?.closest<HTMLElement>('.mantine-Modal-root');
  const box = header?.closest<HTMLElement>('[role="dialog"]');
  if (!root || !box || !root.isConnected || !box.checkVisibility() || prefersReducedMotion() || typeof root.animate !== 'function') return;
  const picture = root.cloneNode(true) as HTMLElement;
  picture.removeAttribute('id');
  for (const named of picture.querySelectorAll('[id]')) named.removeAttribute('id');
  picture.setAttribute('aria-hidden', 'true');
  picture.dataset.leavingBehind = '';
  const inner = picture.querySelector<HTMLElement>('.mantine-Modal-inner');
  if (inner) inner.inert = true;
  document.body.append(picture);
  sameState(root, picture);
  const going: KeyframeAnimationOptions = { duration: SHEET_OUT_MS, easing: SHEET_CURVE, fill: 'forwards' };
  picture.querySelector('.mantine-Modal-overlay')?.animate({ opacity: [1, 0] }, going);
  const gone = picture.querySelector('[role="dialog"]')?.animate({ transform: ['none', deeper ? 'translateX(100%)' : 'translateY(100%)'] }, going);
  const remove = (): void => picture.remove();
  if (gone) gone.onfinish = gone.oncancel = remove;
  window.setTimeout(remove, gone ? SHEET_OUT_MS * 2 : 0);
}
