import { isInstalledWebClient } from './webClient';

export const EDGE_PX = 24;
const TAP_PX = 8;
const FAR_PX = 64;
const FLICK = 0.3;

export function watchEdgeBack(top: () => { back: (() => void) | null } | null): () => void {
  let from: { x: number; y: number; at: number; target: EventTarget | null; tap: boolean } | null = null;

  const start = (event: TouchEvent): void => {
    from = null;
    const [touch] = event.touches;
    if (event.touches.length > 1 || touch.clientX > EDGE_PX || !top()) return;
    const taken = !isInstalledWebClient() && history.length > 1 && event.cancelable;
    if (taken) event.preventDefault();
    from = { x: touch.clientX, y: touch.clientY, at: event.timeStamp, target: event.target, tap: taken };
  };
  const move = (event: TouchEvent): void => {
    if (event.defaultPrevented || event.touches.length > 1) from = null;
  };
  const end = (event: TouchEvent): void => {
    const began = from;
    from = null;
    if (!began) return;
    const [touch] = event.changedTouches;
    const right = touch.clientX - began.x;
    const down = Math.abs(touch.clientY - began.y);
    if (Math.max(Math.abs(right), down) < TAP_PX) {
      if (began.tap && !event.defaultPrevented && began.target instanceof Element) {
        began.target.closest<HTMLElement>('input, textarea, select')?.focus();
        began.target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
      }
      return;
    }
    const meant = right > FAR_PX || right / Math.max(1, event.timeStamp - began.at) > FLICK;
    if (meant && right > down) top()?.back?.();
  };
  const cancel = (): void => { from = null; };

  window.addEventListener('touchstart', start, { capture: true, passive: false });
  window.addEventListener('touchmove', move, { passive: true });
  window.addEventListener('touchend', end);
  window.addEventListener('touchcancel', cancel);
  return () => {
    window.removeEventListener('touchstart', start, { capture: true });
    window.removeEventListener('touchmove', move);
    window.removeEventListener('touchend', end);
    window.removeEventListener('touchcancel', cancel);
  };
}
