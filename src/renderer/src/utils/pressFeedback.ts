export const SHOW_MS = 80;
export const KEEP_MS = 120;
const STILL_PX = 10;

const PRESSABLE = 'button, a[href], summary, label, [role="button"], [role="treeitem"], [role="row"], [role="option"], [role="tab"], [role^="menuitem"]';
const OUT_OF_USE = ':disabled, [data-disabled], [aria-disabled="true"]';

export function showPresses(root: Document): () => void {
  let pressed: Element | null = null;
  let from = { x: 0, y: 0 };
  let timer = 0;

  const light = (): void => { pressed?.setAttribute('data-pressed', ''); };
  const clear = (): void => {
    window.clearTimeout(timer);
    pressed?.removeAttribute('data-pressed');
    pressed = null;
  };
  const down = (event: PointerEvent): void => {
    clear();
    if (event.pointerType === 'mouse' || !event.isPrimary || !(event.target instanceof Element)) return;
    const target = event.target.closest(PRESSABLE);
    if (!target || target.matches(OUT_OF_USE)) return;
    pressed = target;
    from = { x: event.clientX, y: event.clientY };
    timer = window.setTimeout(light, SHOW_MS);
  };
  const move = (event: PointerEvent): void => {
    if (pressed && Math.hypot(event.clientX - from.x, event.clientY - from.y) > STILL_PX) clear();
  };
  const up = (): void => {
    if (!pressed) return;
    window.clearTimeout(timer);
    light();
    timer = window.setTimeout(clear, KEEP_MS);
  };

  const heard = { capture: true, passive: true } as const;
  root.addEventListener('pointerdown', down, heard);
  root.addEventListener('pointermove', move, heard);
  root.addEventListener('pointerup', up, heard);
  root.addEventListener('pointercancel', clear, heard);
  root.addEventListener('contextmenu', clear, heard);
  root.addEventListener('scroll', clear, heard);
  return () => {
    clear();
    root.removeEventListener('pointerdown', down, heard);
    root.removeEventListener('pointermove', move, heard);
    root.removeEventListener('pointerup', up, heard);
    root.removeEventListener('pointercancel', clear, heard);
    root.removeEventListener('contextmenu', clear, heard);
    root.removeEventListener('scroll', clear, heard);
  };
}
