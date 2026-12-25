const HOLD_MS = 500;
const STILL_PX = 10;
const ROWS = '[role="treeitem"], [role="row"]';

export function openMenusByHolding(): void {
  let timer = 0;
  let opened = false;
  let from = { x: 0, y: 0 };
  const release = (): void => {
    window.clearTimeout(timer);
    timer = 0;
  };

  document.addEventListener('touchstart', (event) => {
    release();
    opened = false;
    const { target, touches } = event;
    if (touches.length > 1 || !(target instanceof Element) || target.closest('input, textarea, button')) return;
    const row = target.closest(ROWS);
    if (!row) return;
    from = { x: touches[0].clientX, y: touches[0].clientY };
    timer = window.setTimeout(() => {
      timer = 0;
      opened = !target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: from.x, clientY: from.y }));
    }, HOLD_MS);
  }, { passive: true });
  document.addEventListener('touchmove', ({ touches }) => {
    if (timer && Math.hypot(touches[0].clientX - from.x, touches[0].clientY - from.y) > STILL_PX) release();
  }, { passive: true });
  document.addEventListener('touchend', (event) => {
    release();
    if (opened && event.cancelable) event.preventDefault();
    opened = false;
  }, { passive: false });
  document.addEventListener('touchcancel', release);
  document.addEventListener('contextmenu', ({ isTrusted }) => { if (isTrusted) release(); }, true);
}
